import { formatDay } from './format';
import type { ReiseBeitrag, ReiseRolle } from '../../../api/lib/reisetagebuch-model';
import { beitragPosition, type ReiseKategorie } from '../../../api/lib/reisetagebuch-karte';

/** Logic of the pages of the Reisetagebuch without the browser, tested in `test/reisetagebuch.test.ts`. */

const TAG_MS = 24 * 60 * 60 * 1000;

function tagesNummer(datum: string): number {
  return Math.round(Date.parse(`${datum}T00:00:00Z`) / TAG_MS);
}

export interface ReiseTag {
  datum: string;
  /** Counted from the first day of the diary: „Tag 1“. */
  nummer: number;
  beitraege: ReiseBeitrag[];
}

/** The posts by day, in the order of the timeline. */
export function gruppiereNachTag(beitraege: ReiseBeitrag[]): ReiseTag[] {
  const tage: ReiseTag[] = [];
  const erster = beitraege[0]?.datum;
  for (const beitrag of beitraege) {
    const letzter = tage.at(-1);
    if (letzter?.datum === beitrag.datum) {
      letzter.beitraege.push(beitrag);
    } else {
      tage.push({
        datum: beitrag.datum,
        nummer: tagesNummer(beitrag.datum) - tagesNummer(erster ?? beitrag.datum) + 1,
        beitraege: [beitrag],
      });
    }
  }
  return tage;
}

/** „Fr., 24. Juli 2026“ */
export function tagText(datum: string): string {
  return formatDay(`${datum}T12:00:00Z`, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** „24.–31. Juli 2026“, „24. Juli – 2. Aug. 2026“ or one day; empty without posts. */
export function zeitraumText(von: string | null, bis: string | null): string {
  if (!von || !bis) return '';
  const datum = (d: string, options: Intl.DateTimeFormatOptions) =>
    formatDay(`${d}T12:00:00Z`, options);
  if (von === bis) return datum(von, { day: 'numeric', month: 'long', year: 'numeric' });
  const gleichesJahr = von.slice(0, 4) === bis.slice(0, 4);
  if (gleichesJahr && von.slice(5, 7) === bis.slice(5, 7)) {
    return `${Number(von.slice(8))}.–${datum(bis, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }
  const start = datum(
    von,
    gleichesJahr ? { day: 'numeric', month: 'short' } : { dateStyle: 'medium' }
  );
  return `${start} – ${datum(bis, gleichesJahr ? { day: 'numeric', month: 'short', year: 'numeric' } : { dateStyle: 'medium' })}`;
}

export interface KartenPunkt {
  beitragId: number;
  lat: number;
  lon: number;
  titel: string;
  datum: string;
  kategorie: ReiseKategorie | null;
}

/** Where each post was: its place, else the first photo with a position. In timeline order. */
export function kartenPunkte(beitraege: ReiseBeitrag[]): KartenPunkt[] {
  return beitraege.flatMap((beitrag) => {
    const position = beitragPosition(beitrag);
    if (!position) return [];
    return [
      {
        beitragId: beitrag.id,
        ...position,
        titel: beitrag.titel || beitrag.ort || tagText(beitrag.datum),
        datum: beitrag.datum,
        kategorie: beitrag.kategorie,
      },
    ];
  });
}

/** What the browser read from the camera data of a photo. */
export interface FotoAngaben {
  /** Local time of the camera, `YYYY-MM-DDTHH:mm:ss`. */
  aufgenommenAm: string | null;
  lat: number | null;
  lon: number | null;
}

const zwei = (n: number): string => String(n).padStart(2, '0');

/**
 * Turns what exifr read into the values sent with the upload. exifr reads the camera time as a
 * local time of the device, so the local getters give back what the camera showed.
 */
export function exifAngaben(exif: unknown): FotoAngaben {
  const daten = (exif ?? {}) as Record<string, unknown>;
  const zeit = [daten.DateTimeOriginal, daten.CreateDate].find(
    (wert): wert is Date => wert instanceof Date && !Number.isNaN(wert.getTime())
  );
  const lat = typeof daten.latitude === 'number' ? daten.latitude : null;
  const lon = typeof daten.longitude === 'number' ? daten.longitude : null;
  const hatPosition =
    lat !== null &&
    lon !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    !(lat === 0 && lon === 0);
  return {
    aufgenommenAm: zeit
      ? `${zeit.getFullYear()}-${zwei(zeit.getMonth() + 1)}-${zwei(zeit.getDate())}T${zwei(zeit.getHours())}:${zwei(zeit.getMinutes())}:${zwei(zeit.getSeconds())}`
      : null,
    lat: hatPosition ? lat : null,
    lon: hatPosition ? lon : null,
  };
}

/** The day of a new post: the earliest day the photos were taken, else today. */
export function vorschlagDatum(fotos: FotoAngaben[], heute: string): string {
  const tage = fotos
    .map((foto) => foto.aufgenommenAm?.slice(0, 10))
    .filter((tag): tag is string => !!tag)
    .sort();
  return tage[0] ?? heute;
}

/** A day more than this many days before or after the trip gets a hint. */
const TAGE_AUSSERHALB = 7;

function tageZwischen(von: string, bis: string): number {
  return Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / TAG_MS);
}

/** The day a new post starts on: today while the trip runs, else the day of its last post. */
export function vorschlagTag(beitraege: Pick<ReiseBeitrag, 'datum'>[], heute: string): string {
  const tage = beitraege.map((b) => b.datum).sort();
  const erster = tage[0];
  const letzter = tage.at(-1);
  if (!erster || !letzter) return heute;
  return heute >= erster && tageZwischen(letzter, heute) <= 1 ? heute : letzter;
}

/** „24.07.2026“ */
function tagKurz(datum: string): string {
  return formatDay(`${datum}T12:00:00Z`, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * Hint for a day far outside the trip, which the other posts span; `null` for a day near it.
 * The post being changed (`eigeneId`) is not part of the trip.
 */
export function tagAbweichung(
  beitraege: Pick<ReiseBeitrag, 'id' | 'datum'>[],
  datum: string,
  eigeneId?: number
): string | null {
  const tage = beitraege
    .filter((b) => b.id !== eigeneId)
    .map((b) => b.datum)
    .sort();
  const erster = tage[0];
  const letzter = tage.at(-1);
  if (!datum || !erster || !letzter) return null;
  if (
    tageZwischen(datum, erster) <= TAGE_AUSSERHALB &&
    tageZwischen(letzter, datum) <= TAGE_AUSSERHALB
  ) {
    return null;
  }
  return `Dieser Tag liegt weit außerhalb der Reise (${tagKurz(erster)} bis ${tagKurz(letzter)}). Stimmt das Datum?`;
}

/** The position of a new post: that of the first photo that has one. */
export function vorschlagPosition(fotos: FotoAngaben[]): { lat: number; lon: number } | null {
  const foto = fotos.find((f) => f.lat !== null && f.lon !== null);
  return foto && foto.lat !== null && foto.lon !== null ? { lat: foto.lat, lon: foto.lon } : null;
}

export const ROLLEN_HINWEIS: Record<ReiseRolle, string> = {
  besitzer: 'Schreibt Beiträge, ändert alle Beiträge und entscheidet, wer Zugang hat.',
  autor: 'Schreibt Beiträge und ändert die eigenen.',
  besucher: 'Liest alle Beiträge.',
};

/** „Gesehen von Anna, Ben und 3 weiteren“ */
export function gesehenText(namen: string[]): string {
  if (namen.length === 0) return 'Noch von niemandem gesehen';
  if (namen.length === 1) return `Gesehen von ${namen[0]}`;
  if (namen.length <= 3) {
    return `Gesehen von ${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`;
  }
  const rest = namen.length - 2;
  return `Gesehen von ${namen.slice(0, 2).join(', ')} und ${rest} weiteren`;
}

/** „3 Beiträge · 12 Fotos“ */
export function umfangText(beitraege: number, fotos: number): string {
  const teile = [`${beitraege} ${beitraege === 1 ? 'Beitrag' : 'Beiträge'}`];
  if (fotos > 0) teile.push(`${fotos} ${fotos === 1 ? 'Foto' : 'Fotos'}`);
  return teile.join(' · ');
}
