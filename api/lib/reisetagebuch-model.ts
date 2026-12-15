/**
 * Types and rules of the Reisetagebuch shared by the API and the browser; free of zod and of
 * Node APIs (`BROWSER_SAFE_API_MODULES`). See docs/reisetagebuch.md.
 */

import type { ReiseKategorie, ReiseVerkehrsmittel, ReiseWegpunkt } from './reisetagebuch-karte';

/**
 * What a post is: at a place (a pin on the map), or on the way between the place before and the
 * place after it (a line on the map).
 */
export type ReiseBeitragArt = 'ort' | 'unterwegs';

export const REISE_BEITRAG_ARTEN: readonly ReiseBeitragArt[] = ['ort', 'unterwegs'];

/** What a person may do in a diary: everything, write posts, or read. */
export type ReiseRolle = 'besitzer' | 'autor' | 'besucher';

export const REISE_ROLLEN: readonly ReiseRolle[] = ['besitzer', 'autor', 'besucher'];

export const REISE_ROLLE_NAMEN: Record<ReiseRolle, string> = {
  besitzer: 'Besitzer*in',
  autor: 'Co-Autor*in',
  besucher: 'Besucher*in',
};

/** Format of a stored original. */
export type ReiseFotoTyp = 'jpg' | 'png' | 'webp' | ReiseVideoTyp;

/** Formats of videos, stored as uploaded. */
export type ReiseVideoTyp = 'mp4' | 'mov' | 'webm';

export const REISE_VIDEO_TYPEN: readonly ReiseVideoTyp[] = ['mp4', 'mov', 'webm'];

export function istReiseVideo(typ: ReiseFotoTyp): typ is ReiseVideoTyp {
  return (REISE_VIDEO_TYPEN as readonly string[]).includes(typ);
}

/** Largest video, uploaded in parts of `REISE_VIDEO_TEIL_BYTES`. */
export const REISE_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const REISE_VIDEO_TEIL_BYTES = 4 * 1024 * 1024;

/** Sizes of a photo: the scaled WebP versions and the file as uploaded. */
/** `video` is the video itself, played in parts; `klein` and `gross` are its still image. */
export type ReiseFotoGroesse = 'klein' | 'gross' | 'original' | 'video';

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

/** Owners may change every post, co-authors the posts they wrote or changed. */
export function darfBeitragAendern(
  rolle: ReiseRolle,
  beitrag: { autoren: readonly { login: string }[] },
  login: string
): boolean {
  if (rolle === 'besitzer') return true;
  return rolle === 'autor' && istBeitragAutor(beitrag, login);
}

/** Whether `login` wrote the post or changed it. */
export function istBeitragAutor(
  beitrag: { autoren: readonly { login: string }[] },
  login: string
): boolean {
  const eigene = login.toLowerCase();
  return !!eigene && beitrag.autoren.some((a) => a.login.toLowerCase() === eigene);
}

/** A person who wrote a post or changed it; guests get no logins. */
export interface ReiseAutor {
  login: string;
  name: string;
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
  /** Set for a video: its length; `klein` and `gross` are then its still image. */
  video?: { dauerMs: number | null };
}

export interface ReiseGesehen {
  name: string;
  /** ISO time. */
  am: string;
}

/** The emojis offered first; any other emoji can be chosen as well. */
export const REISE_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🔥'] as const;

/** Most different emojis of one person on one post or photo. */
export const REISE_REAKTIONEN_JE_PERSON = 10;

/** One emoji on a post (`fotoId` null) or on one of its photos. */
export interface ReiseReaktion {
  fotoId: number | null;
  emoji: string;
  anzahl: number;
  /** The person asking reacted with it. */
  ich: boolean;
  /** Names of the people; guests marked with „(Gast)“. */
  namen: string[];
}

export interface ReiseKommentar {
  id: number;
  fotoId: number | null;
  name: string;
  /** Written by a guest without account, who chose the name; shown next to it. */
  gast: boolean;
  text: string;
  /** ISO time. */
  am: string;
  /** Written by the person asking, or the person may delete it as owner. */
  darfLoeschen: boolean;
}

export const REISE_KOMMENTAR_MAX = 2000;

export interface ReiseReaktionInput {
  beitragId: number;
  fotoId: number | null;
  emoji: string;
}

export interface ReiseKommentarInput {
  beitragId: number;
  fotoId: number | null;
  text: string;
}

export interface ReiseBeitrag {
  id: number;
  etag: string;
  art: ReiseBeitragArt;
  datum: string;
  /** Order within the day; the timeline sorts by day, then by this. */
  reihenfolge: number;
  titel: string;
  text: string;
  ort: string;
  lat: number | null;
  lon: number | null;
  /** ISO code of the country of the place, e.g. `DE`. */
  land: string | null;
  kategorie: ReiseKategorie | null;
  /** How the travellers went, for posts `unterwegs`; `null` for posts at a place. */
  verkehrsmittel: ReiseVerkehrsmittel | null;
  /** Points the line of a post `unterwegs` was pulled through, in order. */
  wegpunkte: ReiseWegpunkt[];
  /** The person who created the post. */
  autor: string;
  autorName: string;
  /** Everyone who wrote or changed the post, the creator first. */
  autoren: ReiseAutor[];
  fotos: ReiseFoto[];
  /** Who has seen the post, without its author; only for roles that write. */
  gesehen?: ReiseGesehen[];
  /** Reactions on the post and its photos. */
  reaktionen: ReiseReaktion[];
  /** Comments on the post and its photos, oldest first. */
  kommentare: ReiseKommentar[];
}

/** A request of a guest without account, or a guest who has access. */
export type ReiseGastStatus = 'angefragt' | 'freigegeben';

/** A guest as shown to the people of the diary; address and link only for owners. */
export interface ReiseGast {
  id: number;
  name: string;
  status: ReiseGastStatus;
  email?: string;
  /** The personal link (`/reisetagebuch#t=…`), to pass on by hand. */
  link?: string;
  /** ISO time of the last visit. */
  zuletztDa?: string | null;
}

/** The secret link with which guests ask for access; only for owners. */
export interface ReiseGastLink {
  /** Path with the secret in the fragment, `/reisetagebuch#link=…`. */
  link: string | null;
  /** Requests get access at once, without an owner approving them. */
  autoFreigabe: boolean;
}

/** The public page of the guests. */
export const REISE_GAST_SEITE = '/reisetagebuch';

export function reiseGastLink(token: string): string {
  return `${REISE_GAST_SEITE}#link=${token}`;
}

export function reisePersoenlicherLink(token: string): string {
  return `${REISE_GAST_SEITE}#t=${token}`;
}

/** URL of a photo for a guest; `bild` is the guest's key for photos and map tiles. */
export function reiseGastFotoUrl(fotoId: number, groesse: ReiseFotoGroesse, bild: string): string {
  return `/api/reisetagebuch/fotos/${fotoId}?groesse=${groesse}&g=${encodeURIComponent(bild)}`;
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
  /** Guests without account; requests and details only for owners. */
  gaeste: ReiseGast[];
  /** Only for owners. */
  gastLink?: ReiseGastLink;
}

/** What a guest sees with the personal link. */
export interface ReiseGastAnsicht {
  tagebuch: ReiseTagebuch;
  name: string;
  /** Key for the photos and map tiles of this guest. */
  bild: string;
}

/** Answer to a guest's request. */
export interface ReiseAnfrageErgebnis {
  /** `freigegeben`: the personal link is on its way; `angefragt`: an owner decides. */
  status: ReiseGastStatus;
  mailGesendet: boolean;
}

export interface ReiseTagebuchInput {
  titel: string;
  beschreibung: string;
}

export interface ReiseBeitragInput {
  art: ReiseBeitragArt;
  datum: string;
  /**
   * The post of the same day this one follows; `null` puts it first. Without it a new post or one
   * moved to another day comes last on its day, and a changed post keeps its place.
   */
  nach?: number | null;
  titel: string;
  text: string;
  ort: string;
  lat: number | null;
  lon: number | null;
  land: string | null;
  kategorie: ReiseKategorie | null;
  verkehrsmittel: ReiseVerkehrsmittel | null;
  wegpunkte: ReiseWegpunkt[];
  /** IDs of the photos in their order. */
  fotos: number[];
}

export interface ReisePersonInput {
  login: string;
  name: string;
  rolle: ReiseRolle;
}

/** A file of the export: one photo or video on a post, in the order of the timeline. */
export interface ReiseExportDatei {
  fotoId: number;
  beitragId: number;
  typ: ReiseFotoTyp;
  bytes: number;
  /** Name of the file as uploaded, may be empty. */
  originalName: string;
}

/** A place found by the search or for a position. */
export interface ReiseOrt {
  name: string;
  lat: number;
  lon: number;
  /** ISO code of the country, if Azure Maps named one. */
  land: string | null;
}

/** URL of a photo in one size. */
export function reiseFotoUrl(
  tagebuchId: number,
  fotoId: number,
  groesse: ReiseFotoGroesse
): string {
  return `/api/intern/reisetagebuch/${tagebuchId}/fotos/${fotoId}?groesse=${groesse}`;
}

/** Posts sorted as the timeline shows them: by day, then in their order within the day. */
export function sortiereBeitraege<T extends { datum: string; reihenfolge: number; id: number }>(
  beitraege: T[]
): T[] {
  return [...beitraege].sort(
    (a, b) => a.datum.localeCompare(b.datum) || a.reihenfolge - b.reihenfolge || a.id - b.id
  );
}

/** Gap between the posts of a day, so a post can be put between two without moving others. */
export const REIHENFOLGE_ABSTAND = 1024;

/**
 * The place of a post within its day between the posts `davor` and `danach` (their
 * `reihenfolge`, `undefined` at the start or end); `null` when there is no room left and the
 * day has to be numbered anew.
 */
export function reihenfolgeZwischen(
  davor: number | undefined,
  danach: number | undefined
): number | null {
  if (davor === undefined && danach === undefined) return REIHENFOLGE_ABSTAND;
  if (davor === undefined) return (danach as number) - REIHENFOLGE_ABSTAND;
  if (danach === undefined) return davor + REIHENFOLGE_ABSTAND;
  return danach - davor > 1 ? Math.floor((davor + danach) / 2) : null;
}
