import { z } from 'zod';
import { dailyLimit } from './azure-openai';
import { requestAzureMaps, requestAzureMapsImage } from './azure-maps';
import { CONFIG } from './config';
import type { NikolausCoordinates } from './nikolaus-config';
import { getNikolausSettings } from './nikolaus-settings';

/**
 * Map tiles of the Nikolaus maps (address map and Dispo), fetched from Azure Maps by the API,
 * so the browser never contacts a third party and no key reaches it (#408). Only tiles around
 * the starting point of the teams are served, and a daily limit per instance caps the costs.
 *
 * The terms of Azure Maps forbid caching tiles to serve them to several users, so the API keeps
 * none and lets only the browser of each user keep them, no longer than Azure Maps allows.
 */

export type TileStyle = 'hell' | 'dunkel';

/** Raster tilesets of the Azure Maps Render API per theme of the website. */
const TILESETS: Record<TileStyle, string> = {
  hell: 'microsoft.base.road',
  dunkel: 'microsoft.base.darkgrey',
};

export interface TileAddress {
  style: TileStyle;
  z: number;
  x: number;
  y: number;
}

export interface Tile {
  contentType: string;
  body: Buffer;
  /** How long the browser may keep the tile. */
  maxAgeSeconds: number;
}

export type TileResult =
  | { status: 'ok'; tile: Tile }
  /** Not a tile of the maps: outside the area or too deep. */
  | { status: 'outside' }
  /** Online booking and staff modules are off; may change any moment. */
  | { status: 'off' }
  /** The settings or Azure Maps failed, or the daily limit is used up. */
  | { status: 'unavailable' };

const TIMEOUT_MS = 8000;
const SETTINGS_TTL_MS = 10 * 60_000;
/** The browser keeps a tile at most a day, even if Azure Maps allows longer. */
const MAX_TILE_AGE_SECONDS = 24 * 60 * 60;
/** The copyright notice changes rarely and its service allows only a few requests a second. */
const ATTRIBUTION_TTL_MS = 60 * 60_000;

const admit = dailyLimit(() => CONFIG.mapTiles.maxRequestsPerDay);
type MapArea = NikolausCoordinates | 'off' | 'error';
let area: { value: Promise<MapArea>; expires: number } | undefined;
const attributions = new Map<string, { value: Promise<string[]>; expires: number }>();

/** A tile number as it stands in the path: digits only, no sign, no fraction. */
const tileNumber = z
  .string()
  .regex(/^\d{1,7}$/)
  .transform(Number);

const tileAddressSchema = z
  .object({
    style: z.enum(['hell', 'dunkel']),
    z: tileNumber,
    x: tileNumber,
    y: z
      .string()
      .transform((row) => row.replace(/\.png$/, ''))
      .pipe(tileNumber),
  })
  .refine(({ z: zoom, x, y }) => x < 2 ** zoom && y < 2 ** zoom);

/** Reads `<style>/<z>/<x>/<y>` (the `y` may end in `.png`); null if it is no valid tile. */
export function parseTileAddress(
  style: string | undefined,
  z: string | undefined,
  x: string | undefined,
  y: string | undefined
): TileAddress | null {
  const address = tileAddressSchema.safeParse({ style, z, x, y });
  return address.success && address.data.z <= CONFIG.mapTiles.maxZoom ? address.data : null;
}

export function isTileStyle(value: string | undefined): value is TileStyle {
  return value === 'hell' || value === 'dunkel';
}

/** Latitude of the northern edge of tile row `y` at zoom `z` (Web Mercator). */
function tileLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

function tileLon(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}

/** The square of `radiusKm` around `center` as `[west, south, east, north]`. */
function areaBounds(center: NikolausCoordinates, radiusKm: number): number[] {
  const latDelta = radiusKm / 111.32;
  const lonDelta = radiusKm / (111.32 * Math.cos((center.lat * Math.PI) / 180));
  return [
    center.lon - lonDelta,
    center.lat - latDelta,
    center.lon + lonDelta,
    center.lat + latDelta,
  ];
}

/** Whether the tile touches the square of `radiusKm` around `center`. */
export function isTileInArea(
  tile: Pick<TileAddress, 'z' | 'x' | 'y'>,
  center: NikolausCoordinates,
  radiusKm: number
): boolean {
  const [west, south, east, north] = areaBounds(center, radiusKm);
  return (
    tileLat(tile.y + 1, tile.z) <= north &&
    tileLat(tile.y, tile.z) >= south &&
    tileLon(tile.x, tile.z) <= east &&
    tileLon(tile.x + 1, tile.z) >= west
  );
}

/**
 * The starting point of the teams while the Nikolausdienst shows maps (online booking or staff
 * modules on), read at most every ten minutes because every map loads dozens of tiles.
 */
async function mapArea(): Promise<MapArea> {
  if (!area || area.expires <= Date.now()) {
    const value = getNikolausSettings().then(
      (settings): MapArea =>
        settings.publicActive || settings.staffActive ? settings.area.base : 'off',
      (): MapArea => 'error'
    );
    area = { value, expires: Date.now() + SETTINGS_TTL_MS };
    // Maps that are off or a failed read are checked again with the next request
    void value.then((result) => {
      if (typeof result === 'string' && area?.value === value) area = undefined;
    });
  }
  return area.value;
}

/** One map tile for the Nikolaus maps. Never throws. */
export async function getMapTile(address: TileAddress): Promise<TileResult> {
  const center = await mapArea();
  if (center === 'off') return { status: 'off' };
  if (center === 'error') return { status: 'unavailable' };
  if (!isTileInArea(address, center, CONFIG.mapTiles.areaRadiusKm)) return { status: 'outside' };
  return requestTile(address);
}

/**
 * Fetches one tile from Azure Maps within the daily limit, which all maps share. Never throws;
 * the caller decides first whether the tile may be shown.
 */
export async function requestTile(address: TileAddress): Promise<TileResult> {
  if (!admit()) {
    console.warn(JSON.stringify({ scope: 'map_tiles', event: 'limit', at: Date.now() }));
    return { status: 'unavailable' };
  }
  try {
    const tile = await requestAzureMapsImage({
      method: 'GET',
      path: '/map/tile',
      apiVersion: CONFIG.azureMaps.renderApiVersion,
      query: {
        tilesetId: TILESETS[address.style],
        zoom: String(address.z),
        x: String(address.x),
        y: String(address.y),
        tileSize: '256',
        language: 'de-DE',
      },
      timeoutMs: TIMEOUT_MS,
    });
    return {
      status: 'ok',
      tile: { ...tile, maxAgeSeconds: Math.min(tile.maxAgeSeconds, MAX_TILE_AGE_SECONDS) },
    };
  } catch (error: unknown) {
    console.warn('Azure Maps tile failed', error);
    return { status: 'unavailable' };
  }
}

/**
 * The text outside of tags. Splitting at every `<` leaves none behind, also for nested or broken
 * tags such as `<scr<script>ipt>`; a stray `>` is dropped as well.
 */
function visibleText(html: string): string {
  return html
    .split('<')
    .map((part, index) => {
      if (index === 0) return part;
      const end = part.indexOf('>');
      return end === -1 ? '' : part.slice(end + 1);
    })
    .join('')
    .split('>')
    .join('');
}

const attributionResponseSchema = z.object({ copyrights: z.array(z.unknown()) });

/** The text of the notices, without their links: `<a …>&copy;2026 TomTom</a>` → `©2026 TomTom`. */
export function parseAttribution(value: unknown): string[] {
  const response = attributionResponseSchema.safeParse(value);
  if (!response.success) throw new Error('Azure Maps returned no attribution');
  return response.data.copyrights
    .filter((text): text is string => typeof text === 'string')
    .map((text) =>
      visibleText(text)
        .replace(/&copy;/g, '©')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((text, index, all) => text !== '' && all.indexOf(text) === index);
}

/**
 * The copyright notices Azure Maps requires next to its tiles, for the whole area at one zoom
 * level; an empty list if it is unknown, the map then shows only „© Microsoft“.
 */
export async function getMapAttribution(style: TileStyle, z: number): Promise<string[]> {
  const center = await mapArea();
  if (typeof center === 'string' || z > CONFIG.mapTiles.maxZoom) return [];
  const key = `${style}/${z}`;
  const cached = attributions.get(key);
  // A request still running is shared, also its failure
  const value =
    cached && cached.expires > Date.now()
      ? cached.value
      : requestAttribution(key, style, z, center);
  try {
    return await value;
  } catch (error: unknown) {
    console.warn('Azure Maps attribution failed', error);
    if (attributions.get(key)?.value === value) attributions.delete(key);
    return [];
  }
}

function requestAttribution(
  key: string,
  style: TileStyle,
  z: number,
  center: NikolausCoordinates
): Promise<string[]> {
  const value = requestAttributionText(style, z, areaBounds(center, CONFIG.mapTiles.areaRadiusKm));
  attributions.set(key, { value, expires: Date.now() + ATTRIBUTION_TTL_MS });
  return value;
}

/** The copyright notices of Azure Maps for `[west, south, east, north]` at one zoom level. */
export function requestAttributionText(
  style: TileStyle,
  z: number,
  bounds: number[]
): Promise<string[]> {
  return requestAzureMaps({
    method: 'GET',
    path: '/map/attribution',
    apiVersion: CONFIG.azureMaps.renderApiVersion,
    query: {
      tilesetId: TILESETS[style],
      zoom: String(z),
      bounds: bounds.map((n) => n.toFixed(5)).join(','),
    },
    timeoutMs: TIMEOUT_MS,
  }).then(parseAttribution);
}

/** For tests: forget the area and the notices. */
export function resetMapTiles(): void {
  area = undefined;
  attributions.clear();
}
