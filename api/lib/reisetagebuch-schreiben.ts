import { sql } from 'kysely';
import {
  getDb,
  getSqlErrorNumber,
  inTransaction,
  RecordNotFoundError,
  requireRowversion,
  VersionConflictError,
  type Db,
} from './db';
import { ValidationError } from './validation/errors';
import { loescheReiseTagebuchFotos } from './reisetagebuch-fotos';
import { loescheDateien } from './reisetagebuch-foto-zeilen';
import { loescheResonanz } from './reisetagebuch-reaktionen';
import { platziere, sperreReihenfolge } from './reisetagebuch-reihenfolge';
import type { ReiseBeitragInput, ReiseTagebuchInput } from './reisetagebuch-model';

/** Changes of diaries and posts; the endpoint checks the role first. */

const DUPLICATE_KEY = [2601, 2627];
const DEADLOCK = 1205;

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
  if (fotos.length === 0) return;

  // The endpoint rejects duplicates. For internal callers the last position still wins.
  const positionen = new Map<number, number>();
  for (const [position, fotoId] of fotos.entries()) {
    positionen.set(fotoId, position);
  }
  const werte = sql.join([...positionen].map(([id, position]) => sql`(${id}, ${position})`));
  const result = await sql`
    UPDATE f SET beitrag_id = ${beitragId}, position = v.position
    FROM reise.foto AS f
    JOIN (VALUES ${werte}) AS v(id, position) ON v.id = f.id
    WHERE f.tagebuch_id = ${tagebuchId}
      AND (f.beitrag_id = ${beitragId}
        OR (f.beitrag_id IS NULL AND f.hochgeladen_von = ${login.toLowerCase()}))
  `.execute(trx);
  if (Number(result.numAffectedRows) !== positionen.size) {
    throw new ValidationError({
      fotos: 'Ein Foto ist nicht mehr da. Bitte entferne es und lade es erneut hoch.',
    });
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

export async function erstelleReiseBeitrag(
  tagebuchId: number,
  input: ReiseBeitragInput,
  autor: Person
): Promise<number> {
  return inTransaction(async (trx) => {
    await sperreReihenfolge(trx, tagebuchId);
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
    await sperreReihenfolge(trx, tagebuchId);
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

/** Notes that `person` has seen the posts; their own posts and unknown IDs are skipped. */
export async function merkeGesehen(
  tagebuchId: number,
  beitraege: number[],
  person: Person
): Promise<void> {
  if (beitraege.length === 0) return;
  const db = getDb();
  const login = person.login.toLowerCase();
  const neu = db
    .selectFrom('reise.beitrag as b')
    .select((eb) => [
      'b.id as beitrag_id',
      eb.val(login).as('login'),
      eb.val(person.name).as('name'),
    ])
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
    );
  const insert = db
    .insertInto('reise.gesehen')
    .columns(['beitrag_id', 'login', 'name'])
    .expression(neu);

  // With snapshot reads, another tab can insert a row after NOT EXISTS has read it.
  // A duplicate rolls back the entire statement. Rerun the filter to save the remaining posts.
  let duplicateRetries = new Set(beitraege).size;
  let deadlockRetries = 2;
  for (;;) {
    try {
      await insert.execute();
      return;
    } catch (error: unknown) {
      const number = getSqlErrorNumber(error);
      if (number === DEADLOCK && deadlockRetries-- > 0) continue;
      if (number !== undefined && DUPLICATE_KEY.includes(number) && duplicateRetries-- > 0)
        continue;
      throw error;
    }
  }
}
