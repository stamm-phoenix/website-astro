import { tagText } from './reisetagebuch';
import {
  beitragPosition,
  reiseVerkehrsmittel,
  streckeVon,
  type ReiseStrecke,
} from '../../../api/lib/reisetagebuch-karte';
import type { ReiseBeitrag } from '../../../api/lib/reisetagebuch-model';

/**
 * Posts „Unterwegs“ and the order of the posts within a day in the form of a post, without the
 * browser; tested in `test/reise-unterwegs.test.ts`.
 */

/** A short name of a post for choices: its title, its place or how the travellers went. */
export function beitragName(beitrag: ReiseBeitrag): string {
  if (beitrag.titel) return beitrag.titel;
  if (beitrag.art === 'unterwegs') {
    return reiseVerkehrsmittel(beitrag.verkehrsmittel)?.text ?? 'Unterwegs';
  }
  return beitrag.ort || `Beitrag vom ${tagText(beitrag.datum)}`;
}

/** The post the post `beitragId` follows on its day; `null` if it is the first. */
export function vorgaengerAmTag(
  beitraege: readonly ReiseBeitrag[],
  beitragId: number
): number | null {
  const index = beitraege.findIndex((b) => b.id === beitragId);
  const davor = beitraege[index - 1];
  return index > 0 && davor.datum === beitraege[index].datum ? davor.id : null;
}

/** The last post of the day, after which a new post comes; `null` for a day without posts. */
export function letzterAmTag(
  beitraege: readonly ReiseBeitrag[],
  datum: string,
  ohne?: number
): number | null {
  return beitraege.filter((b) => b.datum === datum && b.id !== ohne).at(-1)?.id ?? null;
}

export interface ReihenfolgeOption {
  /** The post to follow, `null` for the first place of the day. */
  nach: number | null;
  text: string;
}

/** Where a post can go on its day: first, or after each other post of that day. */
export function reihenfolgeOptionen(
  beitraege: readonly ReiseBeitrag[],
  datum: string,
  ohne?: number
): ReihenfolgeOption[] {
  return [
    { nach: null, text: 'Als Erstes am Tag' },
    ...beitraege
      .filter((b) => b.datum === datum && b.id !== ohne)
      .map((b) => ({ nach: b.id, text: `Nach „${beitragName(b)}“` })),
  ];
}

/**
 * The posts as they will be once the post `entwurf` is saved at its day after `nach`, for the
 * line of a post on the way while it is written.
 */
export function mitEntwurf(
  beitraege: readonly ReiseBeitrag[],
  entwurf: ReiseBeitrag,
  nach: number | null
): ReiseBeitrag[] {
  const andere = beitraege.filter((b) => b.id !== entwurf.id);
  let index: number;
  if (nach === null) {
    index = andere.findIndex((b) => b.datum >= entwurf.datum);
    if (index < 0) index = andere.length;
  } else {
    // As on the server: only a post of the same day counts
    index = andere.findIndex((b) => b.id === nach && b.datum === entwurf.datum) + 1;
    if (index <= 0) {
      const spaeter = andere.findIndex((b) => b.datum > entwurf.datum);
      index = spaeter < 0 ? andere.length : spaeter;
    }
  }
  return [...andere.slice(0, index), entwurf, ...andere.slice(index)];
}

/** The leg of the post being written, or `null` without a place on either side. */
export function entwurfStrecke(
  beitraege: readonly ReiseBeitrag[],
  entwurf: ReiseBeitrag,
  nach: number | null
): ReiseStrecke | null {
  const liste = mitEntwurf(beitraege, entwurf, nach);
  return streckeVon(
    liste,
    liste.findIndex((b) => b.id === entwurf.id)
  );
}

/**
 * Whether another post „Unterwegs“ lies between the same two places as the post being written,
 * so both draw the same line.
 */
export function teiltStrecke(
  beitraege: readonly ReiseBeitrag[],
  entwurf: ReiseBeitrag,
  nach: number | null
): boolean {
  const liste = mitEntwurf(beitraege, entwurf, nach);
  const index = liste.findIndex((b) => b.id === entwurf.id);
  for (const richtung of [-1, 1]) {
    for (let i = index + richtung; i >= 0 && i < liste.length; i += richtung) {
      if (beitragPosition(liste[i])) break;
      if (liste[i].art === 'unterwegs' && liste[i].verkehrsmittel) return true;
    }
  }
  return false;
}

/** Inserts a point the line was pulled at between the points `index - 1` and `index`. */
export function fuegeWegpunktEin(
  wegpunkte: readonly [number, number][],
  index: number,
  punkt: [number, number]
): [number, number][] {
  return [...wegpunkte.slice(0, index), punkt, ...wegpunkte.slice(index)];
}

/** A post with nothing in it, the start of a new one in the form. */
export const LEERER_BEITRAG: ReiseBeitrag = {
  id: -1,
  etag: '',
  art: 'ort',
  datum: '',
  reihenfolge: 0,
  titel: '',
  text: '',
  ort: '',
  lat: null,
  lon: null,
  land: null,
  kategorie: null,
  verkehrsmittel: null,
  wegpunkte: [],
  autor: '',
  autorName: '',
  autoren: [],
  fotos: [],
  reaktionen: [],
  kommentare: [],
};
