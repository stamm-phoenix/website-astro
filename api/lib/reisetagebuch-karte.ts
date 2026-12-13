/**
 * The map of the Reisetagebuch, shared by the API and the browser: the kinds of places shown as
 * pins, the means of travel between them and the legs of the trip. Free of zod and of Node APIs
 * (`BROWSER_SAFE_API_MODULES`). See docs/reisetagebuch.md, „Karte“.
 */

/** What a place of a post is; shown as the icon of its pin. */
export type ReiseKategorie =
  | 'zeltplatz'
  | 'huette'
  | 'sehenswert'
  | 'unterkunft'
  | 'essen'
  | 'kaffee'
  | 'natur'
  | 'aktivitaet'
  | 'kultur'
  | 'architektur'
  | 'unterhaltung'
  | 'nachtleben'
  | 'einkaufen'
  | 'transport'
  | 'entspannen'
  | 'anderes';

export interface ReiseKategorieInfo {
  id: ReiseKategorie;
  name: string;
  icon: string;
}

/** In the order of the choice: the places of scouts first, „Anderes“ last. */
export const REISE_KATEGORIEN: readonly ReiseKategorieInfo[] = [
  { id: 'zeltplatz', name: 'Zeltplatz', icon: '⛺' },
  { id: 'huette', name: 'Hütte', icon: '🛖' },
  { id: 'sehenswert', name: 'Sehenswert', icon: '⭐' },
  { id: 'unterkunft', name: 'Unterkunft', icon: '🛏️' },
  { id: 'essen', name: 'Essen', icon: '🍽️' },
  { id: 'kaffee', name: 'Kaffee & Getränke', icon: '☕' },
  { id: 'natur', name: 'Natur', icon: '🌲' },
  { id: 'aktivitaet', name: 'Aktivität', icon: '🧗' },
  { id: 'kultur', name: 'Kultur & Kunst', icon: '🎨' },
  { id: 'architektur', name: 'Architektur', icon: '🏛️' },
  { id: 'unterhaltung', name: 'Unterhaltung', icon: '🎭' },
  { id: 'nachtleben', name: 'Nachtleben', icon: '🍸' },
  { id: 'einkaufen', name: 'Einkaufen', icon: '🛍️' },
  { id: 'transport', name: 'Transport', icon: '🚉' },
  { id: 'entspannen', name: 'Entspannen', icon: '🧘' },
  { id: 'anderes', name: 'Anderes', icon: '📍' },
];

export const REISE_KATEGORIE_IDS = REISE_KATEGORIEN.map((k) => k.id) as [
  ReiseKategorie,
  ...ReiseKategorie[],
];

export function reiseKategorie(id: ReiseKategorie | null): ReiseKategorieInfo | undefined {
  return REISE_KATEGORIEN.find((k) => k.id === id);
}

/** How the travellers came to the place of a post from the place before. */
export type ReiseVerkehrsmittel =
  'flugzeug' | 'zug' | 'bus' | 'auto' | 'schiff' | 'fahrrad' | 'zu_fuss' | 'anderes';

/**
 * How a leg is drawn: along the roads or paths (routed by Azure Maps, straight while that is
 * missing), as the arc of a flight, or straight.
 */
export type ReiseStreckenArt = 'strasse' | 'weg' | 'flug' | 'gerade';

export interface ReiseVerkehrsmittelInfo {
  id: ReiseVerkehrsmittel;
  name: string;
  icon: string;
  /** „Mit dem Bus“, shown on the leg. */
  text: string;
  art: ReiseStreckenArt;
}

export const REISE_VERKEHRSMITTEL: readonly ReiseVerkehrsmittelInfo[] = [
  { id: 'flugzeug', name: 'Flugzeug', icon: '✈️', text: 'Mit dem Flugzeug', art: 'flug' },
  { id: 'zug', name: 'Zug', icon: '🚆', text: 'Mit dem Zug', art: 'gerade' },
  { id: 'bus', name: 'Bus', icon: '🚌', text: 'Mit dem Bus', art: 'strasse' },
  { id: 'auto', name: 'Auto', icon: '🚗', text: 'Mit dem Auto', art: 'strasse' },
  { id: 'schiff', name: 'Schiff oder Fähre', icon: '⛴️', text: 'Mit dem Schiff', art: 'gerade' },
  { id: 'fahrrad', name: 'Fahrrad', icon: '🚲', text: 'Mit dem Fahrrad', art: 'weg' },
  { id: 'zu_fuss', name: 'Zu Fuß', icon: '🥾', text: 'Zu Fuß', art: 'weg' },
  { id: 'anderes', name: 'Anderes', icon: '➡️', text: 'Weiter', art: 'gerade' },
];

export const REISE_VERKEHRSMITTEL_IDS = REISE_VERKEHRSMITTEL.map((v) => v.id) as [
  ReiseVerkehrsmittel,
  ...ReiseVerkehrsmittel[],
];

export function reiseVerkehrsmittel(
  id: ReiseVerkehrsmittel | null
): ReiseVerkehrsmittelInfo | undefined {
  return REISE_VERKEHRSMITTEL.find((v) => v.id === id);
}

export interface ReisePosition {
  lat: number;
  lon: number;
}

/** What the map needs of a post. */
export interface ReiseKartenBeitrag {
  id: number;
  lat: number | null;
  lon: number | null;
  verkehrsmittel: ReiseVerkehrsmittel | null;
  fotos: { lat: number | null; lon: number | null }[];
}

/** Where a post was: its place, else the first photo with a position. */
export function beitragPosition(beitrag: ReiseKartenBeitrag): ReisePosition | null {
  if (beitrag.lat !== null && beitrag.lon !== null) return { lat: beitrag.lat, lon: beitrag.lon };
  const foto = beitrag.fotos.find((f) => f.lat !== null && f.lon !== null);
  return foto && foto.lat !== null && foto.lon !== null ? { lat: foto.lat, lon: foto.lon } : null;
}

/** A leg from the place of the post before to the place of `beitragId`. */
export interface ReiseStrecke {
  beitragId: number;
  verkehrsmittel: ReiseVerkehrsmittel;
  von: ReisePosition;
  nach: ReisePosition;
}

/**
 * The legs of the trip, in the order of the timeline: one to every post with a place and a
 * means of travel, from the last post before it that has a place. Posts without a means of
 * travel get no line; posts in the same place neither.
 */
export function reiseStrecken(beitraege: readonly ReiseKartenBeitrag[]): ReiseStrecke[] {
  const strecken: ReiseStrecke[] = [];
  let vorher: ReisePosition | null = null;
  for (const beitrag of beitraege) {
    const position = beitragPosition(beitrag);
    if (!position) continue;
    if (
      vorher &&
      beitrag.verkehrsmittel &&
      (vorher.lat !== position.lat || vorher.lon !== position.lon)
    ) {
      strecken.push({
        beitragId: beitrag.id,
        verkehrsmittel: beitrag.verkehrsmittel,
        von: vorher,
        nach: position,
      });
    }
    vorher = position;
  }
  return strecken;
}

/** Whether a routed course still belongs to the leg (the posts may have changed since). */
export function gleicheStrecke(
  a: { von: ReisePosition; nach: ReisePosition },
  b: typeof a
): boolean {
  return (
    a.von.lat === b.von.lat &&
    a.von.lon === b.von.lon &&
    a.nach.lat === b.nach.lat &&
    a.nach.lon === b.nach.lon
  );
}

/** The course of a leg along roads or paths, as `[lat, lon]` pairs. */
export interface ReiseStreckenVerlauf {
  beitragId: number;
  von: ReisePosition;
  nach: ReisePosition;
  punkte: [number, number][];
}

const RAD = Math.PI / 180;

/** Distance along the surface of the earth in km. */
export function entfernungKm(a: ReisePosition, b: ReisePosition): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The great circle from `a` to `b` as `[lat, lon]` pairs, as a plane flies. The longitudes go on
 * past ±180°, so a flight over the date line is drawn as one line instead of across the world.
 */
export function grosskreis(a: ReisePosition, b: ReisePosition, schritte = 64): [number, number][] {
  const lat1 = a.lat * RAD;
  const lon1 = a.lon * RAD;
  const lat2 = b.lat * RAD;
  const lon2 = b.lon * RAD;
  const d = entfernungKm(a, b) / 6371;
  if (d < 1e-6)
    return [
      [a.lat, a.lon],
      [b.lat, b.lon],
    ];
  const punkte: [number, number][] = [];
  let letzteLon = a.lon;
  for (let i = 0; i <= schritte; i++) {
    const f = i / schritte;
    const s1 = Math.sin((1 - f) * d) / Math.sin(d);
    const s2 = Math.sin(f * d) / Math.sin(d);
    const x = s1 * Math.cos(lat1) * Math.cos(lon1) + s2 * Math.cos(lat2) * Math.cos(lon2);
    const y = s1 * Math.cos(lat1) * Math.sin(lon1) + s2 * Math.cos(lat2) * Math.sin(lon2);
    const z = s1 * Math.sin(lat1) + s2 * Math.sin(lat2);
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / RAD;
    let lon = Math.atan2(y, x) / RAD;
    while (lon - letzteLon > 180) lon -= 360;
    while (lon - letzteLon < -180) lon += 360;
    letzteLon = lon;
    punkte.push([lat, lon]);
  }
  return punkte;
}
