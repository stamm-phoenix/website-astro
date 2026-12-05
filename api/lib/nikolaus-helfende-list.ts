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
import { getNikolausTeams } from './nikolaus-config';
import { EINTEILUNG_LOCK, loadNikolausDays } from './nikolaus-settings';
import { assertLockedDaysUnchanged } from './nikolaus-day-lock';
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

/** The ticks per day as text, to compare the days of two versions of a helper. */
function ticksByDay(availability: Record<string, HelperRole[]> = {}): Map<string, string> {
  return new Map(
    Object.entries(availability)
      .filter(([, roles]) => roles.length > 0)
      .map(([date, roles]) => [date, [...roles].sort().join('|')])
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
    // The helpers of a locked day are fixed; locking a day takes this lock too
    await lockResource(trx, EINTEILUNG_LOCK);
    await assertLockedDaysUnchanged(trx, new Map(), ticksByDay(input.availability));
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
    // The ticks of a locked day stay as they are; locking a day takes this lock too
    await lockResource(trx, EINTEILUNG_LOCK);
    const before = (await loadAvailability(trx, numericId)).get(numericId);
    await assertLockedDaysUnchanged(trx, ticksByDay(before), ticksByDay(input.availability));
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

/** A day the Steuerung offers, with its teams. */
export interface OfferedDay {
  date: string;
  teams: string[];
}

/** The days the Steuerung offers with their teams, as stored. */
export async function loadOfferedDays(db: Db): Promise<OfferedDay[]> {
  const days = await loadNikolausDays(db);
  return days.map((day) => ({
    date: day.date,
    teams: getNikolausTeams(day.date, { days }).map((team) => team.name),
  }));
}

/**
 * Helper IDs with a team post the Einteilung still shows: on an offered day, in a team still
 * offered that day. Kitchen posts follow from the ticks, and posts of other days or removed
 * teams are dropped by the Einteilung anyway, so none of them keeps a helper from being deleted.
 */
async function helpersOnTeamPosts(
  db: Db,
  offered: OfferedDay[],
  helperId?: number
): Promise<Set<string>> {
  const teams = new Map(offered.map((day) => [day.date, day.teams]));
  if (teams.size === 0) return new Set();
  let query = db
    .selectFrom('nikolaus.assignment')
    .select(['helper_id', 'date', 'team'])
    .where('team', '<>', KITCHEN)
    .where('date', 'in', [...teams.keys()]);
  if (helperId !== undefined) query = query.where('helper_id', '=', helperId);
  const rows = await query.execute();
  return new Set(
    rows
      .filter((row) => teams.get(toDateString(row.date))?.includes(row.team))
      .map((row) => String(row.helper_id))
  );
}

/**
 * Deletes a helper with their availability and their other posts. Who holds a team post the
 * Einteilung still shows is kept (`HelperAssignedError`): a person who cannot come loses their
 * ticks instead, so the Einteilung can show the posts that fell away.
 */
export async function deleteHelper(
  id: string,
  etag?: string,
  offered: (db: Db) => Promise<OfferedDay[]> = loadOfferedDays
): Promise<void> {
  const numericId = parseId(id);
  if (numericId === undefined) throw new RecordNotFoundError();
  const expected = etag === undefined ? undefined : requireRowversion(etag);
  await inTransaction(async (trx) => {
    // The lock of saving the Einteilung: no post is added while the helper is deleted
    await lockResource(trx, EINTEILUNG_LOCK);
    const exists = await trx
      .selectFrom('nikolaus.helper')
      .select('id')
      .where('id', '=', numericId)
      .executeTakeFirst();
    if (!exists) throw new RecordNotFoundError();
    // Nobody with ticks or a post on a locked day is deleted
    const ticks = ticksByDay((await loadAvailability(trx, numericId)).get(numericId));
    const posts = await trx
      .selectFrom('nikolaus.assignment')
      .select('date')
      .where('helper_id', '=', numericId)
      .execute();
    for (const post of posts) ticks.set(toDateString(post.date), 'post');
    await assertLockedDaysUnchanged(trx, ticks, new Map());
    // Read after the lock, which saving the Steuerung takes too: its teams cannot change meanwhile
    if ((await helpersOnTeamPosts(trx, await offered(trx), numericId)).size > 0) {
      throw new HelperAssignedError();
    }
    // The version is checked by the delete itself, so a change saved meanwhile is not lost
    let query = trx.deleteFrom('nikolaus.helper').where('id', '=', numericId);
    if (expected) query = query.where('version', '=', expected);
    const result = await query.executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) throw new VersionConflictError();
  });
}

/** IDs of the helpers who hold a team post the Einteilung still shows; they cannot be deleted. */
export async function getAssignedHelperIds(
  offered: OfferedDay[],
  db: Db = getDb()
): Promise<string[]> {
  return [...(await helpersOnTeamPosts(db, offered))].sort();
}
