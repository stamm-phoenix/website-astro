import {
  getDb,
  getSqlErrorNumber,
  inTransaction,
  lockResource,
  RecordNotFoundError,
  type Db,
} from './db';
import { ValidationError } from './validation/errors';
import { REISE_REAKTIONEN_JE_PERSON } from './reisetagebuch-model';
import type {
  ReiseKommentar,
  ReiseKommentarInput,
  ReiseReaktion,
  ReiseReaktionInput,
} from './reisetagebuch-model';

/**
 * Reactions (emojis) and comments on the posts and photos of the Reisetagebuch. Everyone who
 * may see a diary may react and comment: Leitende with their login, guests as `gast:<id>`.
 * A comment is deleted by the person who wrote it or by an owner.
 */

/** Who reacts or comments: the login or `gast:<id>`, and the name shown. */
export interface ReiseAbsender {
  wer: string;
  name: string;
}

/** Most comments per post, so a leaked guest link cannot flood a diary. */
export const MAX_KOMMENTARE_JE_BEITRAG = 500;

/** Guests choose their names themselves, so their entries are marked. */
function istGast(wer: string): boolean {
  return wer.startsWith('gast:');
}

/** A post or photo deleted between the check and the write. */
function istWeg(error: unknown): boolean {
  return getSqlErrorNumber(error) === 547;
}

export interface ReiseResonanz {
  reaktionen: Map<number, ReiseReaktion[]>;
  kommentare: Map<number, ReiseKommentar[]>;
}

/** Reactions and comments of all posts of a diary, per post, as `wer` sees them. */
export async function ladeReiseResonanz(
  db: Db,
  tagebuchId: number,
  wer: string,
  verwalten: boolean
): Promise<ReiseResonanz> {
  const [reaktionen, kommentare] = await Promise.all([
    db
      .selectFrom('reise.reaktion as r')
      .innerJoin('reise.beitrag as b', 'b.id', 'r.beitrag_id')
      .select(['r.beitrag_id', 'r.foto_id', 'r.emoji', 'r.wer', 'r.name'])
      .where('b.tagebuch_id', '=', tagebuchId)
      .orderBy('r.am')
      .execute(),
    db
      .selectFrom('reise.kommentar as k')
      .innerJoin('reise.beitrag as b', 'b.id', 'k.beitrag_id')
      .select(['k.id', 'k.beitrag_id', 'k.foto_id', 'k.wer', 'k.name', 'k.text', 'k.am'])
      .where('b.tagebuch_id', '=', tagebuchId)
      .orderBy('k.am')
      .orderBy('k.id')
      .execute(),
  ]);
  const ergebnis: ReiseResonanz = { reaktionen: new Map(), kommentare: new Map() };
  for (const r of reaktionen) {
    const liste = ergebnis.reaktionen.get(r.beitrag_id) ?? [];
    let eintrag = liste.find((e) => e.fotoId === r.foto_id && e.emoji === r.emoji);
    if (!eintrag) {
      eintrag = { fotoId: r.foto_id, emoji: r.emoji, anzahl: 0, ich: false, namen: [] };
      liste.push(eintrag);
    }
    eintrag.anzahl++;
    eintrag.namen.push(istGast(r.wer) ? `${r.name} (Gast)` : r.name);
    if (r.wer === wer) eintrag.ich = true;
    ergebnis.reaktionen.set(r.beitrag_id, liste);
  }
  for (const k of kommentare) {
    const liste = ergebnis.kommentare.get(k.beitrag_id) ?? [];
    liste.push({
      id: k.id,
      fotoId: k.foto_id,
      name: k.name,
      gast: istGast(k.wer),
      text: k.text,
      am: k.am.toISOString(),
      darfLoeschen: k.wer === wer || verwalten,
    });
    ergebnis.kommentare.set(k.beitrag_id, liste);
  }
  return ergebnis;
}

/** Checks that the post belongs to the diary and the photo, if any, to the post. */
async function pruefeZiel(
  tagebuchId: number,
  ziel: { beitragId: number; fotoId: number | null }
): Promise<void> {
  const db = getDb();
  const beitrag = await db
    .selectFrom('reise.beitrag')
    .select('id')
    .where('id', '=', ziel.beitragId)
    .where('tagebuch_id', '=', tagebuchId)
    .executeTakeFirst();
  if (!beitrag) throw new RecordNotFoundError();
  if (ziel.fotoId === null) return;
  const foto = await db
    .selectFrom('reise.foto')
    .select('id')
    .where('id', '=', ziel.fotoId)
    .where('beitrag_id', '=', ziel.beitragId)
    .executeTakeFirst();
  if (!foto) throw new RecordNotFoundError();
}

/** Adds the emoji of the person, or takes it back if it was there. */
export async function wechsleReiseReaktion(
  tagebuchId: number,
  input: ReiseReaktionInput,
  absender: ReiseAbsender
): Promise<void> {
  await pruefeZiel(tagebuchId, input);
  const db = getDb();
  const weg = await db
    .deleteFrom('reise.reaktion')
    .where('beitrag_id', '=', input.beitragId)
    .where((eb) =>
      input.fotoId === null ? eb('foto_id', 'is', null) : eb('foto_id', '=', input.fotoId)
    )
    .where('wer', '=', absender.wer)
    .where('emoji', '=', input.emoji)
    .executeTakeFirst();
  if (Number(weg.numDeletedRows) > 0) return;
  try {
    // Count and write one after another, so parallel taps cannot pass the limit
    await inTransaction(async (trx) => {
      await lockResource(trx, `reise-reaktion:${input.beitragId}:${absender.wer}`);
      const { anzahl } = await trx
        .selectFrom('reise.reaktion')
        .select((eb) => eb.fn.countAll<number>().as('anzahl'))
        .where('beitrag_id', '=', input.beitragId)
        .where((eb) =>
          input.fotoId === null ? eb('foto_id', 'is', null) : eb('foto_id', '=', input.fotoId)
        )
        .where('wer', '=', absender.wer)
        .executeTakeFirstOrThrow();
      if (Number(anzahl) >= REISE_REAKTIONEN_JE_PERSON) {
        throw new ValidationError({
          emoji: `Du hast hier schon ${REISE_REAKTIONEN_JE_PERSON} Emojis vergeben. Nimm eins zurück, um ein anderes zu wählen.`,
        });
      }
      await trx
        .insertInto('reise.reaktion')
        .values({
          beitrag_id: input.beitragId,
          foto_id: input.fotoId,
          wer: absender.wer,
          name: absender.name,
          emoji: input.emoji,
        })
        .execute();
    });
  } catch (error: unknown) {
    if (istWeg(error)) throw new RecordNotFoundError();
    // A double tap of the same person: the reaction is there
    if (![2601, 2627].includes(getSqlErrorNumber(error) ?? 0)) throw error;
  }
}

export async function schreibeReiseKommentar(
  tagebuchId: number,
  input: ReiseKommentarInput,
  absender: ReiseAbsender
): Promise<void> {
  await pruefeZiel(tagebuchId, input);
  try {
    // Count and write one after another, so parallel requests cannot pass the limit
    await inTransaction(async (trx) => {
      await lockResource(trx, `reise-kommentare:${input.beitragId}`);
      const { anzahl } = await trx
        .selectFrom('reise.kommentar')
        .select((eb) => eb.fn.countAll<number>().as('anzahl'))
        .where('beitrag_id', '=', input.beitragId)
        .executeTakeFirstOrThrow();
      if (Number(anzahl) >= MAX_KOMMENTARE_JE_BEITRAG) {
        throw new ValidationError({ text: 'Dieser Beitrag hat schon sehr viele Kommentare.' });
      }
      await trx
        .insertInto('reise.kommentar')
        .values({
          beitrag_id: input.beitragId,
          foto_id: input.fotoId,
          wer: absender.wer,
          name: absender.name,
          text: input.text,
        })
        .execute();
    });
  } catch (error: unknown) {
    if (istWeg(error)) throw new RecordNotFoundError();
    throw error;
  }
}

/** Deletes a comment of the diary written by `wer`, or any comment with `verwalten`. */
export async function loescheReiseKommentar(
  tagebuchId: number,
  kommentarId: number,
  wer: string,
  verwalten: boolean
): Promise<void> {
  const result = await getDb()
    .deleteFrom('reise.kommentar')
    .where('id', '=', kommentarId)
    .where('beitrag_id', 'in', (eb) =>
      eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', tagebuchId)
    )
    .$if(!verwalten, (q) => q.where('wer', '=', wer))
    .executeTakeFirst();
  if (Number(result.numDeletedRows) === 0) throw new RecordNotFoundError();
}

/** Deletes the reactions and comments on posts or photos that are deleted next. */
export async function loescheResonanz(
  db: Db,
  ziel: { beitraege?: number[]; fotos?: number[]; tagebuchId?: number }
): Promise<void> {
  for (const table of ['reise.reaktion', 'reise.kommentar'] as const) {
    if (ziel.tagebuchId !== undefined) {
      const tagebuchId = ziel.tagebuchId;
      await db
        .deleteFrom(table)
        .where('beitrag_id', 'in', (eb) =>
          eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', tagebuchId)
        )
        .execute();
    }
    if (ziel.beitraege?.length) {
      await db.deleteFrom(table).where('beitrag_id', 'in', ziel.beitraege).execute();
    }
    if (ziel.fotos?.length) {
      await db.deleteFrom(table).where('foto_id', 'in', ziel.fotos).execute();
    }
  }
}

/** Deletes what a guest wrote and reacted in a diary, e.g. when the access is removed. */
export async function loescheResonanzVon(db: Db, tagebuchId: number, wer: string): Promise<void> {
  for (const table of ['reise.reaktion', 'reise.kommentar'] as const) {
    await db
      .deleteFrom(table)
      .where('wer', '=', wer)
      .where('beitrag_id', 'in', (eb) =>
        eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', tagebuchId)
      )
      .execute();
  }
}
