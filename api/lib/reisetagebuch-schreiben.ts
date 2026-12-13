import {
  getDb,
  getSqlErrorNumber,
  inTransaction,
  lockResource,
  RecordNotFoundError,
  requireRowversion,
  VersionConflictError,
  type Db,
} from './db';
import { ValidationError } from './validation/errors';
import { loescheReiseFoto, loescheReiseTagebuchFotos } from './reisetagebuch-fotos';
import { loescheResonanz } from './reisetagebuch-reaktionen';
import { istReiseVideo, REIHENFOLGE_ABSTAND, reihenfolgeZwischen } from './reisetagebuch-model';
import type {
  ReiseBeitragInput,
  ReiseFoto,
  ReiseFotoTyp,
  ReiseTagebuchInput,
} from './reisetagebuch-model';

/** Changes of diaries, posts and photos; the endpoint checks the role first. */

/** Photos without post older than this are left over from a form that was never saved. */
export const LIEGENGEBLIEBEN_MS = 24 * 60 * 60 * 1000;

const DUPLICATE_KEY = [2601, 2627];

export interface Person {
  login: string;
  name: string;
}

/** Creates a diary with `person` as its owner; returns its ID. */
export async function erstelleReiseTagebuch(
  input: ReiseTagebuchInput,
  person: Person
): Promise<number> {
  return inTransaction(async (trx) => {
    const { id } = await trx
      .insertInto('reise.tagebuch')
      .values({ ...input, erstellt_von: person.login.toLowerCase() })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('reise.mitglied')
      .values({
        tagebuch_id: id,
        login: person.login.toLowerCase(),
        name: person.name,
        rolle: 'besitzer',
        hinzugefuegt_von: person.login.toLowerCase(),
      })
      .execute();
    return id;
  });
}

async function nichtGeaendert(db: Db, table: 'reise.tagebuch' | 'reise.beitrag', id: number) {
  const exists = await db.selectFrom(table).select('id').where('id', '=', id).executeTakeFirst();
  throw exists ? new VersionConflictError() : new RecordNotFoundError();
}

export async function aendereReiseTagebuch(
  id: number,
  input: ReiseTagebuchInput,
  etag: string
): Promise<void> {
  const db = getDb();
  const result = await db
    .updateTable('reise.tagebuch')
    .set(input)
    .where('id', '=', id)
    .where('version', '=', requireRowversion(etag))
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) === 0) await nichtGeaendert(db, 'reise.tagebuch', id);
}

/** Deletes the diary with everything in it, its files last. */
export async function loescheReiseTagebuch(id: number, etag: string): Promise<void> {
  await inTransaction(async (trx) => {
    const version = requireRowversion(etag);
    const tagebuch = await trx
      .selectFrom('reise.tagebuch')
      .select('version')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!tagebuch) throw new RecordNotFoundError();
    if (!tagebuch.version.equals(version)) throw new VersionConflictError();
    await trx
      .deleteFrom('reise.gesehen')
      .where('beitrag_id', 'in', (eb) =>
        eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', id)
      )
      .execute();
    await loescheResonanz(trx, { tagebuchId: id });
    await trx.deleteFrom('reise.foto').where('tagebuch_id', '=', id).execute();
    await trx
      .deleteFrom('reise.beitrag_autor')
      .where('beitrag_id', 'in', (eb) =>
        eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', id)
      )
      .execute();
    await trx.deleteFrom('reise.beitrag').where('tagebuch_id', '=', id).execute();
    await trx.deleteFrom('reise.gast').where('tagebuch_id', '=', id).execute();
    await trx.deleteFrom('reise.mitglied').where('tagebuch_id', '=', id).execute();
    await trx.deleteFrom('reise.tagebuch').where('id', '=', id).execute();
  });
  await loescheReiseTagebuchFotos(id);
}

/**
 * Gives the post its photos in the given order. A photo must belong to the diary and either be
 * on this post already or be uploaded by `login` and not be on any post yet; otherwise the
 * whole change is refused.
 */
async function ordneFotosZu(
  trx: Db,
  tagebuchId: number,
  beitragId: number,
  fotos: number[],
  login: string
): Promise<void> {
  for (const [position, fotoId] of fotos.entries()) {
    const result = await trx
      .updateTable('reise.foto')
      .set({ beitrag_id: beitragId, position })
      .where('id', '=', fotoId)
      .where('tagebuch_id', '=', tagebuchId)
      .where((eb) =>
        eb.or([
          eb('beitrag_id', '=', beitragId),
          eb.and([eb('beitrag_id', 'is', null), eb('hochgeladen_von', '=', login.toLowerCase())]),
        ])
      )
      .executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) {
      throw new ValidationError({
        fotos: 'Ein Foto ist nicht mehr da. Bitte entferne es und lade es erneut hoch.',
      });
    }
  }
}

function beitragWerte(input: ReiseBeitragInput) {
  return {
    art: input.art,
    datum: input.datum,
    titel: input.titel,
    text: input.text,
    ort: input.ort,
    lat: input.lat,
    lon: input.lon,
    land: input.land,
    kategorie: input.kategorie,
    verkehrsmittel: input.verkehrsmittel,
    wegpunkte: input.wegpunkte.length > 0 ? JSON.stringify(input.wegpunkte) : null,
  };
}

/**
 * Puts the post at its place within its day: after the post `nach` of the same day (`null`:
 * first), else at the end of the day, unless `behalten` keeps a changed post where it is.
 * Other posts of the day are numbered anew only when there is no gap left between the two.
 * Runs under the lock of the diary, so two posts never get the same place.
 */
async function platziere(
  trx: Parameters<typeof lockResource>[0],
  tagebuchId: number,
  beitragId: number,
  datum: string,
  nach: number | null | undefined,
  behalten: boolean
): Promise<void> {
  if (nach === undefined && behalten) return;
  await lockResource(trx, `reise.reihenfolge.${tagebuchId}`);
  const tag = await trx
    .selectFrom('reise.beitrag')
    .select(['id', 'reihenfolge'])
    .where('tagebuch_id', '=', tagebuchId)
    .where('datum', '=', datum)
    .where('id', '<>', beitragId)
    .orderBy('reihenfolge')
    .orderBy('id')
    .execute();
  // After a post of another day (moved meanwhile) or an unknown one: the end of the day
  const index = tag.findIndex((b) => b.id === nach);
  const stelle = nach === null ? 0 : index < 0 ? tag.length : index + 1;
  const wert = reihenfolgeZwischen(tag[stelle - 1]?.reihenfolge, tag[stelle]?.reihenfolge);
  if (wert !== null) {
    await trx
      .updateTable('reise.beitrag')
      .set({ reihenfolge: wert })
      .where('id', '=', beitragId)
      .execute();
    return;
  }
  const neu = [...tag.slice(0, stelle), { id: beitragId, reihenfolge: NaN }, ...tag.slice(stelle)];
  for (const [i, b] of neu.entries()) {
    const reihenfolge = (i + 1) * REIHENFOLGE_ABSTAND;
    if (b.reihenfolge === reihenfolge) continue;
    await trx.updateTable('reise.beitrag').set({ reihenfolge }).where('id', '=', b.id).execute();
  }
}

export async function erstelleReiseBeitrag(
  tagebuchId: number,
  input: ReiseBeitragInput,
  autor: Person
): Promise<number> {
  return inTransaction(async (trx) => {
    const { id } = await trx
      .insertInto('reise.beitrag')
      .values({
        tagebuch_id: tagebuchId,
        autor: autor.login.toLowerCase(),
        autor_name: autor.name,
        ...beitragWerte(input),
      })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    await platziere(trx, tagebuchId, id, input.datum, input.nach, false);
    await merkeAutor(trx, id, autor);
    await ordneFotosZu(trx, tagebuchId, id, input.fotos, autor.login);
    return id;
  });
}

/** Adds the person to the authors of the post, unless they are there already. */
async function merkeAutor(trx: Db, beitragId: number, person: Person): Promise<void> {
  const login = person.login.toLowerCase();
  const da = await trx
    .selectFrom('reise.beitrag_autor')
    .select('login')
    .where('beitrag_id', '=', beitragId)
    .where('login', '=', login)
    .executeTakeFirst();
  if (da) return;
  await trx
    .insertInto('reise.beitrag_autor')
    .values({ beitrag_id: beitragId, login, name: person.name })
    .execute();
  // Authors are no readers of the post, also when they read it before changing it
  await trx
    .deleteFrom('reise.gesehen')
    .where('beitrag_id', '=', beitragId)
    .where('login', '=', login)
    .execute();
}

/**
 * Changes a post; photos no longer in `input.fotos` are deleted. Whoever changes a post becomes
 * one of its authors.
 */
export async function aendereReiseBeitrag(
  tagebuchId: number,
  beitragId: number,
  input: ReiseBeitragInput,
  etag: string,
  person: Person
): Promise<void> {
  const login = person.login;
  const entfernt = await inTransaction(async (trx) => {
    const vorher = await trx
      .selectFrom('reise.beitrag')
      .select('datum')
      .where('id', '=', beitragId)
      .where('tagebuch_id', '=', tagebuchId)
      .executeTakeFirst();
    const result = await trx
      .updateTable('reise.beitrag')
      .set({ ...beitragWerte(input), geaendert_am: new Date() })
      .where('id', '=', beitragId)
      .where('tagebuch_id', '=', tagebuchId)
      .where('version', '=', requireRowversion(etag))
      .executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) await nichtGeaendert(trx, 'reise.beitrag', beitragId);
    await platziere(
      trx,
      tagebuchId,
      beitragId,
      input.datum,
      input.nach,
      vorher?.datum === input.datum
    );
    await merkeAutor(trx, beitragId, person);
    const bisher = await trx
      .selectFrom('reise.foto')
      .select(['id', 'datei'])
      .where('beitrag_id', '=', beitragId)
      .execute();
    const weg = bisher.filter((foto) => !input.fotos.includes(foto.id));
    if (weg.length > 0) {
      await loescheResonanz(trx, { fotos: weg.map((foto) => foto.id) });
      await trx
        .deleteFrom('reise.foto')
        .where(
          'id',
          'in',
          weg.map((foto) => foto.id)
        )
        .execute();
    }
    await ordneFotosZu(trx, tagebuchId, beitragId, input.fotos, login);
    return weg.map((foto) => foto.datei);
  });
  await loescheDateien(tagebuchId, entfernt);
}

export async function loescheReiseBeitrag(
  tagebuchId: number,
  beitragId: number,
  etag: string
): Promise<void> {
  const dateien = await inTransaction(async (trx) => {
    const beitrag = await trx
      .selectFrom('reise.beitrag')
      .select('version')
      .where('id', '=', beitragId)
      .where('tagebuch_id', '=', tagebuchId)
      .executeTakeFirst();
    if (!beitrag) throw new RecordNotFoundError();
    if (!beitrag.version.equals(requireRowversion(etag))) throw new VersionConflictError();
    const fotos = await trx
      .selectFrom('reise.foto')
      .select('datei')
      .where('beitrag_id', '=', beitragId)
      .execute();
    await trx.deleteFrom('reise.gesehen').where('beitrag_id', '=', beitragId).execute();
    await loescheResonanz(trx, { beitraege: [beitragId] });
    await trx.deleteFrom('reise.foto').where('beitrag_id', '=', beitragId).execute();
    await trx.deleteFrom('reise.beitrag_autor').where('beitrag_id', '=', beitragId).execute();
    await trx.deleteFrom('reise.beitrag').where('id', '=', beitragId).execute();
    return fotos.map((foto) => foto.datei);
  });
  await loescheDateien(tagebuchId, dateien);
}

/** Deletes files of photos whose rows are gone; a failure leaves files nobody can open. */
async function loescheDateien(tagebuchId: number, dateien: string[]): Promise<void> {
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

/** Notes that `person` has seen the posts; their own posts and unknown IDs are skipped. */
export async function merkeGesehen(
  tagebuchId: number,
  beitraege: number[],
  person: Person
): Promise<void> {
  if (beitraege.length === 0) return;
  const db = getDb();
  const login = person.login.toLowerCase();
  const neu = await db
    .selectFrom('reise.beitrag as b')
    .select('b.id')
    .where('b.tagebuch_id', '=', tagebuchId)
    .where('b.id', 'in', beitraege)
    // Authors do not count as readers of their own post; the creator also for posts written
    // before reise.beitrag_autor existed
    .where('b.autor', '<>', login)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('reise.beitrag_autor as a')
            .select('a.beitrag_id')
            .whereRef('a.beitrag_id', '=', 'b.id')
            .where('a.login', '=', login)
        )
      )
    )
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('reise.gesehen as g')
            .select('g.beitrag_id')
            .whereRef('g.beitrag_id', '=', 'b.id')
            .where('g.login', '=', login)
        )
      )
    )
    .execute();
  for (const { id } of neu) {
    try {
      await db
        .insertInto('reise.gesehen')
        .values({ beitrag_id: id, login, name: person.name })
        .execute();
    } catch (error: unknown) {
      // Another tab of the same person was faster
      if (!DUPLICATE_KEY.includes(getSqlErrorNumber(error) ?? 0)) throw error;
    }
  }
}
