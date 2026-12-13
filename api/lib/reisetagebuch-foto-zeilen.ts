import { getDb } from './db';
import { loescheReiseFoto } from './reisetagebuch-fotos';
import { istReiseVideo, type ReiseFoto, type ReiseFotoTyp } from './reisetagebuch-model';

/** The rows of uploaded photos and videos before they belong to a post (docs/reisetagebuch.md). */

/** Photos without post older than this are left over from a form that was never saved. */
export const LIEGENGEBLIEBEN_MS = 24 * 60 * 60 * 1000;

/** Deletes files of photos whose rows are gone; a failure leaves files nobody can open. */
export async function loescheDateien(tagebuchId: number, dateien: string[]): Promise<void> {
  for (const datei of dateien) {
    try {
      await loescheReiseFoto(tagebuchId, datei);
    } catch (error: unknown) {
      console.warn(
        JSON.stringify({ scope: 'reisetagebuch', event: 'foto_nicht_geloescht', tagebuchId }),
        error
      );
    }
  }
}

export interface NeuesFoto {
  datei: string;
  typ: ReiseFotoTyp;
  originalName: string;
  bytes: number;
  breite: number;
  hoehe: number;
  aufgenommenAm: string | null;
  lat: number | null;
  lon: number | null;
  /** Length of a video; undefined for photos. */
  dauerMs?: number | null;
}

/** Whether a photo or video is recorded with this folder. */
export async function reiseFotoDateiVergeben(datei: string): Promise<boolean> {
  const row = await getDb()
    .selectFrom('reise.foto')
    .select('id')
    .where('datei', '=', datei)
    .executeTakeFirst();
  return row !== undefined;
}

/** Records an uploaded photo or video whose files are stored; it has no post yet. */
export async function speichereFotoZeile(
  tagebuchId: number,
  foto: NeuesFoto,
  login: string
): Promise<ReiseFoto> {
  const { id } = await getDb()
    .insertInto('reise.foto')
    .values({
      tagebuch_id: tagebuchId,
      beitrag_id: null,
      datei: foto.datei,
      original_typ: foto.typ,
      original_name: foto.originalName,
      bytes: foto.bytes,
      breite: foto.breite,
      hoehe: foto.hoehe,
      aufgenommen_am: foto.aufgenommenAm,
      lat: foto.lat,
      lon: foto.lon,
      dauer_ms: foto.dauerMs ?? null,
      hochgeladen_von: login.toLowerCase(),
    })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  return {
    id,
    breite: foto.breite,
    hoehe: foto.hoehe,
    aufgenommenAm: foto.aufgenommenAm,
    lat: foto.lat,
    lon: foto.lon,
    ...(istReiseVideo(foto.typ) ? { video: { dauerMs: foto.dauerMs ?? null } } : {}),
  };
}

/** Deletes a photo `login` uploaded that is on no post yet; false if there is none. */
export async function loescheUnveroeffentlichtesFoto(
  tagebuchId: number,
  fotoId: number,
  login: string
): Promise<boolean> {
  const row = await getDb()
    .deleteFrom('reise.foto')
    .output('deleted.datei')
    .where('id', '=', fotoId)
    .where('tagebuch_id', '=', tagebuchId)
    .where('beitrag_id', 'is', null)
    .where('hochgeladen_von', '=', login.toLowerCase())
    .executeTakeFirst();
  if (!row) return false;
  await loescheDateien(tagebuchId, [row.datei]);
  return true;
}

/** Deletes photos of the diary that were uploaded long ago but never got a post. */
export async function loescheLiegengebliebeneFotos(
  tagebuchId: number,
  now: number = Date.now()
): Promise<number> {
  const rows = await getDb()
    .deleteFrom('reise.foto')
    .output('deleted.datei')
    .where('tagebuch_id', '=', tagebuchId)
    .where('beitrag_id', 'is', null)
    .where('hochgeladen_am', '<', new Date(now - LIEGENGEBLIEBEN_MS))
    .execute();
  await loescheDateien(
    tagebuchId,
    rows.map((row) => row.datei)
  );
  return rows.length;
}
