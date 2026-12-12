/**
 * Types and rules of the Reisetagebuch shared by the API and the browser; free of zod and of
 * Node APIs (`BROWSER_SAFE_API_MODULES`). See docs/reisetagebuch.md.
 */

/** What a person may do in a diary: everything, write posts, or read. */
export type ReiseRolle = 'besitzer' | 'autor' | 'besucher';

export const REISE_ROLLEN: readonly ReiseRolle[] = ['besitzer', 'autor', 'besucher'];

export const REISE_ROLLE_NAMEN: Record<ReiseRolle, string> = {
  besitzer: 'Besitzer:in',
  autor: 'Co-Autor:in',
  besucher: 'Besucher:in',
};

/** Format of a stored original. */
export type ReiseFotoTyp = 'jpg' | 'png' | 'webp';

/** Sizes of a photo: the scaled WebP versions and the file as uploaded. */
export type ReiseFotoGroesse = 'klein' | 'gross' | 'original';

/** Largest photo the API accepts, below the body limit of the server (40 MiB). */
export const REISE_FOTO_MAX_BYTES = 30 * 1024 * 1024;
/** Most photos of one post. */
export const REISE_FOTOS_PRO_BEITRAG = 100;

/** Whether the role may write posts. */
export function darfSchreiben(rolle: ReiseRolle): boolean {
  return rolle === 'besitzer' || rolle === 'autor';
}

/** Whether the role may change the diary itself and who has access. */
export function darfVerwalten(rolle: ReiseRolle): boolean {
  return rolle === 'besitzer';
}

/** Owners may change every post, co-authors only their own. */
export function darfBeitragAendern(
  rolle: ReiseRolle,
  beitrag: { autor: string },
  login: string
): boolean {
  if (rolle === 'besitzer') return true;
  return rolle === 'autor' && beitrag.autor.toLowerCase() === login.toLowerCase();
}

/** Who has seen a post is shown to the people who write, not to visitors. */
export function siehtGesehen(rolle: ReiseRolle): boolean {
  return darfSchreiben(rolle);
}

/** A diary in the list of the diaries one has access to. */
export interface ReiseTagebuchKarte {
  id: number;
  titel: string;
  rolle: ReiseRolle;
  /** First and last day of the posts; `null` without posts. */
  von: string | null;
  bis: string | null;
  beitraege: number;
  fotos: number;
  /** The first photo of the first post, as cover. */
  titelFoto: number | null;
}

export interface ReisePerson {
  id: number;
  login: string;
  name: string;
  rolle: ReiseRolle;
}

export interface ReiseFoto {
  id: number;
  breite: number;
  hoehe: number;
  /** Local time from the camera, `YYYY-MM-DDTHH:mm:ss`. */
  aufgenommenAm: string | null;
  lat: number | null;
  lon: number | null;
}

export interface ReiseGesehen {
  name: string;
  /** ISO time. */
  am: string;
}

export interface ReiseBeitrag {
  id: number;
  etag: string;
  datum: string;
  titel: string;
  text: string;
  ort: string;
  lat: number | null;
  lon: number | null;
  autor: string;
  autorName: string;
  fotos: ReiseFoto[];
  /** Who has seen the post, without its author; only for roles that write. */
  gesehen?: ReiseGesehen[];
}

/** A diary with everything shown on its page. */
export interface ReiseTagebuch {
  id: number;
  etag: string;
  titel: string;
  beschreibung: string;
  rolle: ReiseRolle;
  /** Login of the person asking, lower case. */
  login: string;
  personen: ReisePerson[];
  /** Sorted by day, then by creation. */
  beitraege: ReiseBeitrag[];
}

export interface ReiseTagebuchInput {
  titel: string;
  beschreibung: string;
}

export interface ReiseBeitragInput {
  datum: string;
  titel: string;
  text: string;
  ort: string;
  lat: number | null;
  lon: number | null;
  /** IDs of the photos in their order. */
  fotos: number[];
}

export interface ReisePersonInput {
  login: string;
  name: string;
  rolle: ReiseRolle;
}

/** A place found by the search or for a position. */
export interface ReiseOrt {
  name: string;
  lat: number;
  lon: number;
}

/** URL of a photo in one size. */
export function reiseFotoUrl(
  tagebuchId: number,
  fotoId: number,
  groesse: ReiseFotoGroesse
): string {
  return `/api/intern/reisetagebuch/${tagebuchId}/fotos/${fotoId}?groesse=${groesse}`;
}

/** Posts sorted as the timeline shows them: by day, then in the order they were written. */
export function sortiereBeitraege<T extends { datum: string; id: number }>(beitraege: T[]): T[] {
  return [...beitraege].sort((a, b) => a.datum.localeCompare(b.datum) || a.id - b.id);
}
