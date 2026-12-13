import {
  requestAttributionText,
  requestTile,
  type TileAddress,
  type TileResult,
  type TileStyle,
} from './map-tiles';
import { CONFIG } from './config';
import { dailyLimit } from './azure-openai';

/**
 * Map tiles anywhere in the world for the trips of the Reisetagebuch. Unlike the Nikolaus maps
 * they are not limited to an area: logged-in Leitende get them (`/api/intern/karte/…`), guests
 * of a diary with their picture key (`/api/reisetagebuch/karte/…`). The daily limit of all maps
 * caps the costs; guests have a smaller share of it (`maxGuestRequestsPerDay`), so they can never
 * use up the maps of the Nikolausdienst and the Leitende.
 */

const ATTRIBUTION_TTL_MS = 60 * 60_000;
const WELT = [-180, -85, 180, 85];
const attributions = new Map<string, { value: Promise<string[]>; expires: number }>();

export function getWorldMapTile(address: TileAddress): Promise<TileResult> {
  return requestTile(address);
}

const admitGuest = dailyLimit(() => CONFIG.mapTiles.maxGuestRequestsPerDay);

/** A tile for a guest of a diary; `unavailable` once the guests' share of the day is used. */
export function getGuestWorldMapTile(address: TileAddress): Promise<TileResult> {
  if (!admitGuest()) return Promise.resolve({ status: 'unavailable' });
  return requestTile(address);
}

/** The copyright notices for the whole world at one zoom level; empty if unknown. */
export async function getWorldMapAttribution(style: TileStyle, z: number): Promise<string[]> {
  if (z > CONFIG.mapTiles.maxZoom) return [];
  const key = `${style}/${z}`;
  const cached = attributions.get(key);
  const value =
    cached && cached.expires > Date.now() ? cached.value : requestAttributionText(style, z, WELT);
  if (value !== cached?.value)
    attributions.set(key, { value, expires: Date.now() + ATTRIBUTION_TTL_MS });
  try {
    return await value;
  } catch (error: unknown) {
    console.warn('Azure Maps attribution failed', error);
    if (attributions.get(key)?.value === value) attributions.delete(key);
    return [];
  }
}
