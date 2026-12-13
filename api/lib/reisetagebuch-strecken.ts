import { isAzureMapsConfigured, requestAzureMaps } from './azure-maps';
import { CONFIG } from './config';
import { parseRoutePath } from './travel-times';
import {
  entfernungKm,
  reiseStrecken,
  reiseVerkehrsmittel,
  streckenEckpunkte,
  type ReiseKartenBeitrag,
  type ReisePosition,
  type ReiseStrecke,
  type ReiseStreckenVerlauf,
} from './reisetagebuch-karte';

/**
 * The course of the legs of a diary along roads and paths, via Azure Maps (docs/reisetagebuch.md,
 * „Karte“). Legs by plane, train or ship are drawn in the browser. Nothing is stored; answers are
 * kept in memory for a few hours, as for the routes of the Nikolausdienst. A leg Azure Maps cannot
 * route stays out of the answer, and the map draws it straight.
 */

const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 6 * 60 * 60_000;
/** A failure (timeout, overload, no route) is tried again after a minute. */
const FEHLER_TTL_MS = 60_000;
const CACHE_MAX = 500;
/** The answer comes after this at the latest; legs not routed by then stay straight. */
const FRIST_MS = 20_000;
/** Most legs routed for one diary, so one request stays short. */
export const MAX_GEROUTETE_STRECKEN = 60;
/** Longer legs are not routed: by car across a continent, on foot or by bike a long day. */
export const MAX_KM = { strasse: 2500, weg: 300 } as const;
const GLEICHZEITIG = 4;
/** Most points of one course; enough for a line on the map, small enough for the phone. */
const MAX_PUNKTE = 400;

const cache = new Map<string, { punkte: [number, number][] | null; bis: number }>();

export type ReiseRoutenModus = 'driving' | 'walking';
type Modus = ReiseRoutenModus;

function schluessel(modus: Modus, punkte: readonly ReisePosition[]): string {
  return [modus, ...punkte.flatMap((p) => [p.lat, p.lon])].join(',');
}

/** Length of a line through the points, in km. */
export function laengeKm(punkte: readonly ReisePosition[]): number {
  return punkte.slice(1).reduce((summe, p, i) => summe + entfernungKm(punkte[i], p), 0);
}

/** Squared distance of `p` from the segment `a`–`b`, in degrees (good enough to thin a line). */
function abstand2(p: [number, number], a: [number, number], b: [number, number]): number {
  const [x, y] = p;
  const [x1, y1] = a;
  const dx = b[0] - x1;
  const dy = b[1] - y1;
  const laenge2 = dx * dx + dy * dy;
  const t = laenge2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / laenge2));
  const ex = x1 + t * dx - x;
  const ey = y1 + t * dy - y;
  return ex * ex + ey * ey;
}

/** Douglas–Peucker: drops points closer than `toleranz` degrees to the line. */
function vereinfache(punkte: [number, number][], toleranz: number): [number, number][] {
  if (punkte.length <= 2) return punkte;
  const behalten = new Uint8Array(punkte.length);
  behalten[0] = 1;
  behalten[punkte.length - 1] = 1;
  const stapel: [number, number][] = [[0, punkte.length - 1]];
  const t2 = toleranz * toleranz;
  while (stapel.length > 0) {
    const [anfang, ende] = stapel.pop()!;
    let weitester = -1;
    let max = t2;
    for (let i = anfang + 1; i < ende; i++) {
      const d = abstand2(punkte[i], punkte[anfang], punkte[ende]);
      if (d > max) {
        max = d;
        weitester = i;
      }
    }
    if (weitester >= 0) {
      behalten[weitester] = 1;
      stapel.push([anfang, weitester], [weitester, ende]);
    }
  }
  return punkte.filter((_, i) => behalten[i] === 1);
}

/** Thins a course until it has at most `MAX_PUNKTE` points. */
export function verkleinereVerlauf(punkte: [number, number][]): [number, number][] {
  let toleranz = 0.0002;
  let ergebnis = vereinfache(punkte, toleranz);
  while (ergebnis.length > MAX_PUNKTE) {
    toleranz *= 2;
    ergebnis = vereinfache(punkte, toleranz);
  }
  return ergebnis.map(([lat, lon]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]);
}

/**
 * The course through the points (start, points pulled to, end) along roads or paths. Its
 * longitudes continue from the start as the map draws it, also past the date line.
 */
export async function route(
  modus: Modus,
  punkteEin: readonly ReisePosition[],
  /** Courses while a line is pulled are asked once; they would push saved legs out. */
  merken = true
): Promise<[number, number][] | null> {
  const punkte = await routeAzure(modus, punkteEin, merken);
  if (!punkte || punkteEin.length === 0) return punkte;
  return setzeLaengenFort(punkte, punkteEin[0].lon);
}

/**
 * The course with its longitudes continuing from `startLon` without jumps of 360°, as the map
 * draws a line that was pulled past the date line.
 */
export function setzeLaengenFort(
  punkte: readonly [number, number][],
  startLon: number
): [number, number][] {
  let vorher = startLon;
  return punkte.map(([lat, lon]) => {
    let weiter = lon;
    while (weiter - vorher > 180) weiter -= 360;
    while (weiter - vorher < -180) weiter += 360;
    vorher = weiter;
    return [lat, weiter];
  });
}

async function routeAzure(
  modus: Modus,
  punkteEin: readonly ReisePosition[],
  merken: boolean
): Promise<[number, number][] | null> {
  // Points pulled past the date line lie on the map, but Azure Maps wants -180 to 180
  const eingabe = punkteEin.map((p) => ({
    lat: p.lat,
    lon: ((((p.lon + 180) % 360) + 360) % 360) - 180,
  }));
  const key = schluessel(modus, eingabe);
  const bekannt = cache.get(key);
  if (bekannt && bekannt.bis > Date.now()) return bekannt.punkte;
  let punkte: [number, number][] | null;
  try {
    const body = await requestAzureMaps({
      method: 'POST',
      path: '/route/directions',
      apiVersion: CONFIG.azureMaps.routeApiVersion,
      body: {
        type: 'FeatureCollection',
        features: eingabe.map((p, index) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
          properties: { pointIndex: index, pointType: 'waypoint' },
        })),
        travelMode: modus,
        routeOutputOptions: ['routePath'],
      },
      timeoutMs: TIMEOUT_MS,
    });
    punkte = verkleinereVerlauf(parseRoutePath(body));
  } catch (error: unknown) {
    // No route between the places (an island, another continent) or the service failed
    console.warn(
      'Azure Maps route of a Reisetagebuch leg failed, the map draws it straight',
      error
    );
    punkte = null;
  }
  if (!merken) return punkte;
  if (cache.size >= CACHE_MAX) {
    const aeltester = cache.keys().next().value;
    if (aeltester !== undefined) cache.delete(aeltester);
  }
  cache.set(key, { punkte, bis: Date.now() + (punkte ? CACHE_TTL_MS : FEHLER_TTL_MS) });
  return punkte;
}

/** The legs that are routed along roads or paths, at most `MAX_GEROUTETE_STRECKEN`. */
export function zuRoutendeStrecken(
  beitraege: readonly ReiseKartenBeitrag[]
): (ReiseStrecke & { modus: Modus })[] {
  return reiseStrecken(beitraege)
    .flatMap((strecke) => {
      const art = reiseVerkehrsmittel(strecke.verkehrsmittel)?.art;
      if (art !== 'strasse' && art !== 'weg') return [];
      if (laengeKm(streckenEckpunkte(strecke)) > MAX_KM[art]) return [];
      return [{ ...strecke, modus: (art === 'strasse' ? 'driving' : 'walking') as Modus }];
    })
    .slice(0, MAX_GEROUTETE_STRECKEN);
}

/** The courses of the legs along roads and paths that Azure Maps could route. */
export async function routeReiseStrecken(
  beitraege: readonly ReiseKartenBeitrag[]
): Promise<ReiseStreckenVerlauf[]> {
  if (!isAzureMapsConfigured()) return [];
  const offen = zuRoutendeStrecken(beitraege);
  const ergebnis: ReiseStreckenVerlauf[] = [];
  let naechste = 0;
  async function arbeite(): Promise<void> {
    while (naechste < offen.length) {
      const strecke = offen[naechste++];
      const punkte = await route(strecke.modus, streckenEckpunkte(strecke));
      if (punkte) {
        ergebnis.push({
          beitragId: strecke.beitragId,
          von: strecke.von,
          nach: strecke.nach,
          wegpunkte: [...strecke.wegpunkte],
          punkte,
        });
      }
    }
  }
  // Courses that finish later still land in the cache for the next visit
  let frist: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(GLEICHZEITIG, offen.length) }, arbeite)),
    new Promise<void>((resolve) => {
      frist = setTimeout(resolve, FRIST_MS);
    }),
  ]);
  clearTimeout(frist);
  naechste = offen.length;
  return [...ergebnis];
}
