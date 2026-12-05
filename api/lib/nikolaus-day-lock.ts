import type { Transaction } from 'kysely';
import type { Database } from './db-schema';
import { getDb, inTransaction, lockResource } from './db';
import type { Db } from './db';
import { CAPACITY_LOCK, EINTEILUNG_LOCK, dispoLock } from './nikolaus-settings';
import { listNikolausStates, mutateNikolausState, readNikolausState } from './nikolaus-state';

/**
 * Lock of one visit day of the Nikolausdienst: everything of the day is planned and stays as it
 * is (bookings, helpers and their ticks, Einteilung, Dispo, the day in the Steuerung) until
 * someone unlocks it. Only checking visits off keeps working. Stored in `nikolaus.state`.
 */
export interface DayLock {
  /** First name of the person who locked the day. */
  by: string;
  /** When it was locked (ISO). */
  at: string;
}

export const DAY_LOCK_PREFIX = 'day-lock:';

/** A change touches a locked day. Answered with 423 and the message. */
export class DayLockedError extends Error {
  readonly statusCode = 423;

  constructor(date: string) {
    super(
      `Der ${formatDay(date)} ist gesperrt, weil er fertig geplant ist. Nichts wurde gespeichert. Entsperre den Tag in der Dispo, wenn du doch noch etwas ändern musst.`
    );
    this.name = 'DayLockedError';
  }
}

/** `2026-12-05` → `5.12.`, without depending on the locale of the host. */
function formatDay(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${day}.${month}.`;
}

function lockKey(date: string): string {
  return `${DAY_LOCK_PREFIX}${date}`;
}

function parseLock(value: unknown): DayLock | null {
  if (typeof value !== 'object' || value === null) return null;
  const { by, at } = value as Record<string, unknown>;
  return typeof by === 'string' && typeof at === 'string' ? { by, at } : null;
}

export async function getDayLock(date: string, db: Db = getDb()): Promise<DayLock | null> {
  return parseLock((await readNikolausState(lockKey(date), db))?.data);
}

/** The locked days. */
export async function getLockedDays(db: Db = getDb()): Promise<Set<string>> {
  const locks = await listNikolausStates(DAY_LOCK_PREFIX, db);
  return new Set(
    locks
      .filter((lock) => parseLock(lock.data))
      .map((lock) => lock.key.slice(DAY_LOCK_PREFIX.length))
  );
}

/** Refuses a change of a locked day. */
export async function assertDayUnlocked(date: string, db: Db = getDb()): Promise<void> {
  if (await getDayLock(date, db)) throw new DayLockedError(date);
}

/**
 * Refuses a change that makes any locked day look different: `before` and `after` give what
 * the change touches per day (e.g. its rows as JSON); days missing on one side count as empty.
 */
export async function assertLockedDaysUnchanged(
  db: Db,
  before: Map<string, string>,
  after: Map<string, string>
): Promise<void> {
  const changed = [...new Set([...before.keys(), ...after.keys()])]
    .filter((date) => (before.get(date) ?? '') !== (after.get(date) ?? ''))
    .sort();
  if (changed.length === 0) return;
  const locked = await getLockedDays(db);
  const hit = changed.find((date) => locked.has(date));
  if (hit) throw new DayLockedError(hit);
}

/** Groups items by day and serializes each group in a stable order, for comparing days. */
export function byDay<T>(items: T[], date: (item: T) => string, key: (item: T) => string) {
  const days = new Map<string, string[]>();
  for (const item of items) {
    const list = days.get(date(item)) ?? [];
    list.push(key(item));
    days.set(date(item), list);
  }
  return new Map([...days].map(([day, keys]) => [day, keys.sort().join('|')]));
}

/**
 * Locks or unlocks a day. Runs under the locks of the bookings, the Einteilung and the day's
 * Dispo (in the order of the Steuerung), so a change that started before cannot slip past it.
 * Locking an already locked day keeps who locked it.
 */
export async function setDayLock(
  date: string,
  locked: boolean,
  by: string,
  now: Date = new Date()
): Promise<DayLock | null> {
  return inTransaction(async (trx: Transaction<Database>) => {
    await lockResource(trx, CAPACITY_LOCK);
    await lockResource(trx, EINTEILUNG_LOCK);
    await lockResource(trx, dispoLock(date));
    if (!locked) {
      await trx.deleteFrom('nikolaus.state').where('state_key', '=', lockKey(date)).execute();
      return null;
    }
    const next = await mutateNikolausState<DayLock | null>(
      lockKey(date),
      parseLock,
      (current) => current ?? { by, at: now.toISOString() },
      trx
    );
    return next ?? null;
  });
}

/** Removes the locks of all days, e.g. with the bookings after the season. */
export async function deleteDayLocks(db: Db = getDb()): Promise<number> {
  const keys = (await listNikolausStates(DAY_LOCK_PREFIX, db)).map((lock) => lock.key);
  if (keys.length === 0) return 0;
  const result = await db
    .deleteFrom('nikolaus.state')
    .where('state_key', 'in', keys)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}
