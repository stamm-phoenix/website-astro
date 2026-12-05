import type { Selectable, Updateable } from 'kysely';
import type { HelperTable } from './db-schema';
import {
  RecordNotFoundError,
  VersionConflictError,
  getDb,
  inTransaction,
  lockResource,
  parseId,
  parseStringList,
  toDateString,
  toVersion,
  requireRowversion,
} from './db';
import type { Db } from './db';
import type { HelperRole } from './nikolaus-einteilung';
import { HELPER_ROLES, KITCHEN } from './nikolaus-einteilung';
import { EINTEILUNG_LOCK } from './nikolaus-settings';
import type { HelperInput } from './validation/nikolaus-helfende';

/** A helper of the Nikolausdienst. */
export interface Helper extends HelperInput {
  id: string;
  etag: string;
  /** Stufen whose suggestion from the Stufen-Abgleich was rejected; not part of the form. */
  rejectedStufen: string[];
}

function mapHelper(
  row: Selectable<HelperTable>,
  availability: Record<string, HelperRole[]>
): Helper {
  return {
    id: String(row.id),
    etag: toVersion(row.version),
    name: row.name.trim(),
    availability,
    positiveTags: parseStringList(row.positive_tags),
    negativeTags: parseStringList(row.negative_tags),
    notes: row.notes,
    rejectedStufen: parseStringList(row.rejected_stufen),
  };
}

/** Availability per helper ID, roles in the order of `HELPER_ROLES`. */
async function loadAvailability(
  db: Db,
  helperId?: number
): Promise<Map<number, Record<string, HelperRole[]>>> {
  let query = db.selectFrom('nikolaus.helper_availability').selectAll();
  if (helperId !== undefined) query = query.where('helper_id', '=', helperId);
  const byHelper = new Map<number, Record<string, Set<string>>>();
  for (const row of await query.execute()) {
    const dates = byHelper.get(row.helper_id) ?? {};
    const date = toDateString(row.date);
    (dates[date] ??= new Set()).add(row.role);
    byHelper.set(row.helper_id, dates);
  }
  return new Map(
    [...byHelper].map(([id, dates]) => [
      id,
      Object.fromEntries(
        Object.keys(dates)
          .sort()
          .map((date) => [date, HELPER_ROLES.filter((role) => dates[date].has(role))])
      ),
    ])
  );
}

/** All helpers, sorted by name. */
export async function getHelpers(): Promise<Helper[]> {
  const db = getDb();
  const [rows, availability] = await Promise.all([
    db.selectFrom('nikolaus.helper').selectAll().execute(),
    loadAvailability(db),
  ]);
  return rows
    .map((row) => mapHelper(row, availability.get(row.id) ?? {}))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export async function getHelper(id: string): Promise<Helper | undefined> {
  const numericId = parseId(id);
  if (numericId === undefined) return undefined;
  const db = getDb();
  const row = await db
    .selectFrom('nikolaus.helper')
    .selectAll()
    .where('id', '=', numericId)
    .executeTakeFirst();
  if (!row) return undefined;
  return mapHelper(row, (await loadAvailability(db, numericId)).get(numericId) ?? {});
}

function toColumns(input: HelperInput) {
  return {
    name: input.name,
    notes: input.notes,
    positive_tags: JSON.stringify(input.positiveTags),
    negative_tags: JSON.stringify(input.negativeTags),
  };
}

function availabilityRows(helperId: number, input: HelperInput) {
  return Object.entries(input.availability).flatMap(([date, roles]) =>
    roles.map((role) => ({ helper_id: helperId, date, role }))
  );
}

/**
 * Changes the helper row; with a version only if it still matches.
 * Without a version the change is unconditional (forms of older clients send none).
 */
async function updateRow(
  db: Db,
  id: number,
  etag: string | undefined,
  values: Updateable<HelperTable>
): Promise<void> {
  let query = db.updateTable('nikolaus.helper').set(values).where('id', '=', id);
  if (etag !== undefined) query = query.where('version', '=', requireRowversion(etag));
  const result = await query.executeTakeFirst();
  if (Number(result.numUpdatedRows) > 0) return;
  const exists = await db
    .selectFrom('nikolaus.helper')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst();
  throw exists ? new VersionConflictError() : new RecordNotFoundError();
}

/**
 * Updates the fields set by the Stufen-Abgleich. They are not part of `toColumns`, so saving
 * the helper form never overwrites them.
 */
export async function updateHelperStufen(
  id: string,
  update: { negativeTags?: string[]; rejectedStufen?: string[] },
  etag?: string
): Promise<void> {
  const numericId = parseId(id);
  if (numericId === undefined) throw new RecordNotFoundError();
  const values: Updateable<HelperTable> = {};
  if (update.negativeTags) values.negative_tags = JSON.stringify(update.negativeTags);
  if (update.rejectedStufen) values.rejected_stufen = JSON.stringify(update.rejectedStufen);
  await updateRow(getDb(), numericId, etag, values);
}

export async function createHelper(input: HelperInput): Promise<string> {
  return inTransaction(async (trx) => {
    const { id } = await trx
      .insertInto('nikolaus.helper')
      .values(toColumns(input))
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    const rows = availabilityRows(id, input);
    if (rows.length > 0)
      await trx.insertInto('nikolaus.helper_availability').values(rows).execute();
    return String(id);
  });
}

export async function updateHelper(id: string, input: HelperInput, etag?: string): Promise<void> {
  const numericId = parseId(id);
  if (numericId === undefined) throw new RecordNotFoundError();
  await inTransaction(async (trx) => {
    await updateRow(trx, numericId, etag, toColumns(input));
    await trx
      .deleteFrom('nikolaus.helper_availability')
      .where('helper_id', '=', numericId)
      .execute();
    const rows = availabilityRows(numericId, input);
    if (rows.length > 0)
      await trx.insertInto('nikolaus.helper_availability').values(rows).execute();
  });
}

/** The helper holds a post in the saved Einteilung and is therefore kept. */
export class HelperAssignedError extends Error {
  constructor() {
    super(
      'Die Person ist schon in einem Team eingeteilt und wurde nicht gelöscht. Wenn sie nicht kann, nimm ihr alle Haken raus, teil in der Einteilung jemand anderen ein und speichere die Einteilung.'
    );
    this.name = 'HelperAssignedError';
  }
}

/**
 * Team posts of the saved Einteilung on the given days, the days the Steuerung offers. Kitchen
 * posts follow from the ticks, and posts of other days (last season) can no longer be changed,
 * so neither keeps a helper from being deleted.
 */
function teamPosts(db: Db, dates: string[]) {
  return db
    .selectFrom('nikolaus.assignment')
    .select('helper_id')
    .where('team', '<>', KITCHEN)
    .where('date', 'in', dates);
}

/**
 * Deletes a helper with their availability and their kitchen and past posts. Who holds a team
 * post on one of `dates` is kept (`HelperAssignedError`): a person who cannot come loses their
 * ticks instead, so the Einteilung can show the posts that fell away.
 */
export async function deleteHelper(id: string, dates: string[], etag?: string): Promise<void> {
  const numericId = parseId(id);
  if (numericId === undefined) throw new RecordNotFoundError();
  const expected = etag === undefined ? undefined : requireRowversion(etag);
  await inTransaction(async (trx) => {
    // The lock of saving the Einteilung: no post is added while the helper is deleted
    await lockResource(trx, EINTEILUNG_LOCK);
    const helper = await trx
      .selectFrom('nikolaus.helper')
      .select('version')
      .where('id', '=', numericId)
      .executeTakeFirst();
    if (!helper) throw new RecordNotFoundError();
    if (expected && !helper.version.equals(expected)) throw new VersionConflictError();
    if (dates.length > 0) {
      const post = await teamPosts(trx, dates)
        .where('helper_id', '=', numericId)
        .executeTakeFirst();
      if (post) throw new HelperAssignedError();
    }
    await trx.deleteFrom('nikolaus.helper').where('id', '=', numericId).execute();
  });
}

/** IDs of the helpers who hold a team post on one of `dates`; they cannot be deleted. */
export async function getAssignedHelperIds(dates: string[], db: Db = getDb()): Promise<string[]> {
  if (dates.length === 0) return [];
  const rows = await teamPosts(db, dates).distinct().execute();
  return rows.map((row) => String(row.helper_id)).sort();
}
