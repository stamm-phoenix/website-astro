import { z } from 'zod';
import { isAzureMapsConfigured, requestAzureMaps } from './azure-maps';
import { CONFIG } from './config';
import type { ReiseOrt } from './reisetagebuch-model';

/**
 * Places of the Reisetagebuch via Azure Maps: a search by name anywhere in the world, and the
 * name of a position from the camera data. Nothing is cached or stored; the post keeps the
 * chosen name and position.
 */

const TIMEOUT_MS = 5000;

export class OrtssucheNichtErreichbar extends Error {
  constructor() {
    super('Ortssuche nicht erreichbar');
    this.name = 'OrtssucheNichtErreichbar';
  }
}

const text = z
  .unknown()
  .optional()
  .transform((value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined));

const featureSchema = z.object({
  geometry: z.object({
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)], z.unknown()),
  }),
  properties: z.object({
    address: z
      .object({
        formattedAddress: text,
        locality: text,
        adminDistricts: z
          .array(
            z
              .object({ name: text, shortName: text })
              .catch({ name: undefined, shortName: undefined })
          )
          .catch([]),
        countryRegion: z
          .object({ name: text, ISO: text })
          .catch({ name: undefined, ISO: undefined }),
      })
      .catch({
        formattedAddress: undefined,
        locality: undefined,
        adminDistricts: [],
        countryRegion: { name: undefined, ISO: undefined },
      }),
  }),
});

type Feature = z.infer<typeof featureSchema>;

function features(body: unknown): Feature[] {
  const parsed = z.object({ features: z.array(z.unknown()) }).safeParse(body);
  if (!parsed.success) throw new OrtssucheNichtErreichbar();
  return parsed.data.features.flatMap((feature) => {
    const result = featureSchema.safeParse(feature);
    return result.success ? [result.data] : [];
  });
}

/** A short name: the town and the country, or the address Azure Maps wrote. */
export function ortsName(feature: Feature, kurz: boolean): string {
  const { address } = feature.properties;
  const region = address.adminDistricts[0]?.name;
  const teile = [address.locality ?? region, address.countryRegion.name].filter(
    (teil): teil is string => !!teil
  );
  if (kurz && teile.length > 0) return [...new Set(teile)].join(', ');
  return address.formattedAddress ?? teile.join(', ');
}

function toOrt(feature: Feature, kurz: boolean): ReiseOrt | undefined {
  const [lon, lat] = feature.geometry.coordinates;
  const name = ortsName(feature, kurz).slice(0, 200);
  if (!name) return undefined;
  const iso = feature.properties.address.countryRegion.ISO?.toUpperCase();
  return {
    name,
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(lon * 1e6) / 1e6,
    land: iso && /^[A-Z]{2}$/.test(iso) ? iso : null,
  };
}

async function anfrage(path: string, query: Record<string, string>): Promise<Feature[]> {
  if (!isAzureMapsConfigured()) throw new OrtssucheNichtErreichbar();
  try {
    return features(
      await requestAzureMaps({
        method: 'GET',
        path,
        apiVersion: CONFIG.azureMaps.searchApiVersion,
        query,
        timeoutMs: TIMEOUT_MS,
      })
    );
  } catch {
    throw new OrtssucheNichtErreichbar();
  }
}

/** Up to five places matching the search, anywhere in the world. */
export async function sucheReiseOrte(suche: string): Promise<ReiseOrt[]> {
  const gefunden = await anfrage('/geocode', { query: suche, top: '5' });
  const orte = gefunden.flatMap((feature) => toOrt(feature, false) ?? []);
  // Azure Maps names one place several times (town, district); the first name is enough
  return orte.filter(
    (ort, index) =>
      orte.findIndex((o) => o.name === ort.name || (o.lat === ort.lat && o.lon === ort.lon)) ===
      index
  );
}

/** The name of the town at a position, e.g. from the camera data of a photo. */
export async function benenneReiseOrt(lat: number, lon: number): Promise<ReiseOrt | null> {
  const [feature] = await anfrage('/reverseGeocode', { coordinates: `${lon},${lat}` });
  const ort = feature ? toOrt(feature, true) : undefined;
  // The name belongs to the position of the photo, not to the centre of the town
  return ort
    ? { ...ort, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 }
    : null;
}
