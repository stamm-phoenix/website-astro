/**
 * Attendance in the Gruppenstunden (#217, `docs/anwesenheit.md`): per Stufe and date, which
 * children of the CampFlow member list were there, plus guests and what the group did. Stored
 * in Azure SQL (`gruppenstunde.*`, migration `0004_anwesenheit.sql`); children only by their
 * CampFlow ID, their names come from CampFlow when a Termin is shown.
 */
import { sql } from 'kysely';
import type { Transaction } from 'kysely';
import type {
  AnwesenheitGuest,
  AnwesenheitMeeting,
  AnwesenheitStufeName,
} from './anwesenheit-model';
import { STUFE_SLUGS, attendanceSnapshot, isStufeSlug } from './anwesenheit-model';
import type { CampflowPerson } from './campflow';
import { CampflowError, campflowGet, getCampflowMembers } from './campflow';
import { CONFIG } from './config';
import type { Db } from './db';
import {
  VersionConflictError,
  getDb,
  inTransaction,
  lockResource,
  toDateString,
  toVersion,
  requireRowversion,
} from './db';
import type { Database } from './db-schema';
import type { Leitende } from './leitende-list';
import { dateToLocalParts } from './nikolaus-config';
import { toStufenMember } from './nikolaus-stufen';
import type { CancelledInput } from './validation/nikolaus-besuch';
import { STUFEN } from './validation/constants';
import { ValidationError } from './validation/errors';

export function stufeFromSlug(slug: string | undefined): AnwesenheitStufeName | undefined {
  return slug !== undefined && isStufeSlug(slug) ? STUFE_SLUGS[slug] : undefined;
}

/** Format of a CampFlow person ID, e.g. `per_AbC123`. */
export const PERSON_ID_PATTERN = /^per_[A-Za-z0-9]{1,60}$/;

/**
 * The first date whose attendance still names the children. Older Termine keep only the
 * counts and can no longer be changed.
 */
export function retentionStart(now: Date = new Date()): string {
  const [year, month, day] = dateToLocalParts(now).date.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1 - CONFIG.anwesenheit.retentionMonths, day));
  return start.toISOString().slice(0, 10);
}

/** Whether attendance of the Termin can still be changed. */
export function isEditable(termin: Termin, now: Date = new Date()): boolean {
  return termin.date >= retentionStart(now);
}

/** Removes CampFlow IDs and guest names of Termine before the retention start. */
export async function anonymizeExpired(now: Date = new Date()): Promise<number> {
  const result = await getDb()
    .updateTable('gruppenstunde.attendance')
    .set({ person_id: null, guest_name: null })
    .where((eb) => eb.or([eb('person_id', 'is not', null), eb('guest_name', 'is not', null)]))
    .where('meeting_id', 'in', (eb) =>
      eb.selectFrom('gruppenstunde.meeting').select('id').where('date', '<', retentionStart(now))
    )
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

// --- Reading ---

/**
 * All Termine with the number of children who were there or excused, newest first; `range`
 * (`YYYY-MM-DD`, both ends included) limits them to a period.
 */
export async function getMeetingSummaries(range?: {
  from: string;
  to: string;
}): Promise<AnwesenheitMeeting[]> {
  let query = getDb()
    .selectFrom('gruppenstunde.meeting as m')
    .leftJoin('gruppenstunde.attendance as a', 'a.meeting_id', 'm.id')
    .select([
      'm.stufe',
      'm.date',
      'm.notes',
      'm.cancelled',
      sql<number>`SUM(CASE WHEN a.guest = 0 AND a.excused = 0 AND a.absent = 0 THEN 1 ELSE 0 END)`.as('members'),
      sql<number>`SUM(CASE WHEN a.excused = 1 THEN 1 ELSE 0 END)`.as('excused'),
      sql<number>`SUM(CASE WHEN a.guest = 1 THEN 1 ELSE 0 END)`.as('guests'),
    ])
    .groupBy(['m.id', 'm.stufe', 'm.date', 'm.notes', 'm.cancelled'])
    .orderBy('m.date', 'desc')
    .orderBy('m.stufe');
  if (range) query = query.where('m.date', '>=', range.from).where('m.date', '<=', range.to);
  const rows = await query.execute();
  return rows.map((row) => ({
    stufe: row.stufe,
    date: toDateString(row.date),
    members: Number(row.members),
    excused: Number(row.excused),
    guests: Number(row.guests),
    notes: row.notes,
    cancelled: row.cancelled,
  }));
}

/** What is recorded for one Termin; an unrecorded Termin has no etag and nobody present. */
export interface MeetingRecord {
  /** Version of the notes, `null` while the Termin does not exist yet. */
  etag: string | null;
  notes: string;
  cancelled: boolean;
  presentIds: string[];
  excusedIds: string[];
  /** A child was set to „Abwesend“ explicitly, so the Termin counts as recorded. */
  markedAbsent: boolean;
  /** Children who were there, whose IDs were removed after the retention period. */
  anonymized: number;
  /** Children who were excused, whose IDs were removed after the retention period. */
  anonymizedExcused: number;
  guests: AnwesenheitGuest[];
  /** Guests whose names were removed after the retention period. */
  anonymizedGuests: number;
}

export async function getMeetingRecord(termin: Termin, db: Db = getDb()): Promise<MeetingRecord> {
  const meeting = await db
    .selectFrom('gruppenstunde.meeting')
    .select(['id', 'version', 'notes', 'cancelled'])
    .where('stufe', '=', termin.stufe)
    .where('date', '=', termin.date)
    .executeTakeFirst();
  if (!meeting) {
    return {
      etag: null,
      notes: '',
      cancelled: false,
      presentIds: [],
      excusedIds: [],
      markedAbsent: false,
      anonymized: 0,
      anonymizedExcused: 0,
      guests: [],
      anonymizedGuests: 0,
    };
  }
  const rows = await db
    .selectFrom('gruppenstunde.attendance')
    .select(['id', 'guest', 'person_id', 'guest_name', 'excused', 'absent'])
    .where('meeting_id', '=', meeting.id)
    .orderBy('id')
    .execute();
  const named = rows.filter((row) => row.guest && row.guest_name !== null);
  const members = (excused: boolean) =>
    rows.filter((row) => !row.guest && !row.absent && row.excused === excused);
  const ids = (excused: boolean) =>
    members(excused).flatMap((row) => (row.person_id === null ? [] : [row.person_id]));
  const anonymized = (excused: boolean) =>
    members(excused).filter((row) => row.person_id === null).length;
  return {
    etag: toVersion(meeting.version),
    notes: meeting.notes,
    cancelled: meeting.cancelled,
    presentIds: ids(false),
    excusedIds: ids(true),
    markedAbsent: rows.some((row) => row.absent),
    anonymized: anonymized(false),
    anonymizedExcused: anonymized(true),
    guests: named.map((row) => ({ id: String(row.id), name: row.guest_name ?? '' })),
    anonymizedGuests: rows.filter((row) => row.guest && row.guest_name === null).length,
  };
}

/**
 * The record as `anonymizeExpired` leaves it: no CampFlow IDs and no guest names, only the
 * counts. For Termine before the retention start, so a read never depends on the removal having
 * finished first.
 */
export function withoutNames(record: MeetingRecord): MeetingRecord {
  return {
    ...record,
    presentIds: [],
    excusedIds: [],
    anonymized: record.anonymized + record.presentIds.length,
    anonymizedExcused: record.anonymizedExcused + record.excusedIds.length,
    guests: [],
    anonymizedGuests: record.anonymizedGuests + record.guests.length,
  };
}

// --- Writing ---

/** One Gruppenstunde: a Stufe on a date (`YYYY-MM-DD`). */
export interface Termin {
  stufe: AnwesenheitStufeName;
  date: string;
}

function meetingIdOf(db: Db, termin: Termin) {
  return db
    .selectFrom('gruppenstunde.meeting')
    .select('id')
    .where('stufe', '=', termin.stufe)
    .where('date', '=', termin.date);
}

interface MeetingRow {
  id: number;
  cancelled: boolean;
}

/**
 * Runs `work` in a transaction that holds the lock of the Termin, with the row of the Termin;
 * creates the Termin first if needed.
 */
function withMeeting<T>(
  termin: Termin,
  actor: string,
  work: (trx: Transaction<Database>, meeting: MeetingRow) => Promise<T>
): Promise<T> {
  return inTransaction(async (trx) => {
    await lockResource(trx, `gruppenstunde:${termin.stufe}:${termin.date}`);
    const existing = await trx
      .selectFrom('gruppenstunde.meeting')
      .select(['id', 'cancelled'])
      .where('stufe', '=', termin.stufe)
      .where('date', '=', termin.date)
      .executeTakeFirst();
    const meeting =
      existing ??
      (await trx
        .insertInto('gruppenstunde.meeting')
        .values({ stufe: termin.stufe, date: termin.date, updated_by: actor })
        .output(['inserted.id', 'inserted.cancelled'])
        .executeTakeFirstOrThrow());
    return work(trx, meeting);
  });
}

/** Attendance can only be recorded while the Gruppenstunde is not marked as cancelled. */
function requireHeld(meeting: MeetingRow): void {
  if (meeting.cancelled) {
    throw new ValidationError({
      cancelled:
        'Diese Gruppenstunde ist als ausgefallen markiert. Nimm „Ausgefallen“ zurück, um Kinder einzutragen.',
    });
  }
}

/**
 * Marks a child as present or excused, which replace each other; repeating it changes
 * nothing.
 */
export async function markChild(
  termin: Termin,
  personId: string,
  excused: boolean,
  actor: string
): Promise<void> {
  await withMeeting(termin, actor, async (trx, meeting) => {
    requireHeld(meeting);
    const existing = await trx
      .selectFrom('gruppenstunde.attendance')
      .select('id')
      .where('meeting_id', '=', meeting.id)
      .where('person_id', '=', personId)
      .executeTakeFirst();
    if (existing) {
      await trx
        .updateTable('gruppenstunde.attendance')
        .set({ excused, absent: false })
        .where('id', '=', existing.id)
        .execute();
      return;
    }
    await trx
      .insertInto('gruppenstunde.attendance')
      .values({
        meeting_id: meeting.id,
        guest: false,
        person_id: personId,
        guest_name: null,
        excused,
      })
      .execute();
  });
}

/** Removes a child's entry, for a child who is no longer a current member; records nothing. */
export async function removeChild(termin: Termin, personId: string): Promise<void> {
  await inTransaction(async (trx) => {
    await lockResource(trx, `gruppenstunde:${termin.stufe}:${termin.date}`);
    await trx
      .deleteFrom('gruppenstunde.attendance')
      .where('person_id', '=', personId)
      .where('meeting_id', 'in', meetingIdOf(trx, termin))
      .execute();
  });
}

/**
 * Marks a child as absent: neither present nor excused. The row keeps the answer, so a Termin
 * nobody came to counts as recorded; repeating it changes nothing.
 */
export async function markAbsent(termin: Termin, personId: string, actor: string): Promise<void> {
  await withMeeting(termin, actor, async (trx, meeting) => {
    requireHeld(meeting);
    const updated = await trx
      .updateTable('gruppenstunde.attendance')
      .set({ excused: false, absent: true })
      .where('meeting_id', '=', meeting.id)
      .where('person_id', '=', personId)
      .executeTakeFirst();
    if (Number(updated.numUpdatedRows) > 0) return;
    await trx
      .insertInto('gruppenstunde.attendance')
      .values({
        meeting_id: meeting.id,
        guest: false,
        person_id: personId,
        guest_name: null,
        absent: true,
      })
      .execute();
  });
}

export async function addGuest(
  termin: Termin,
  name: string,
  actor: string
): Promise<AnwesenheitGuest> {
  return withMeeting(termin, actor, async (trx, meeting) => {
    requireHeld(meeting);
    const { id } = await trx
      .insertInto('gruppenstunde.attendance')
      .values({ meeting_id: meeting.id, guest: true, person_id: null, guest_name: name })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    return { id: String(id), name };
  });
}

/** Removes a guest of the Termin; a guest that is already gone is fine. */
export async function removeGuest(termin: Termin, id: number): Promise<void> {
  await inTransaction(async (trx) => {
    await lockResource(trx, `gruppenstunde:${termin.stufe}:${termin.date}`);
    await trx
      .deleteFrom('gruppenstunde.attendance')
      .where('id', '=', id)
      .where('guest', '=', true)
      .where('meeting_id', 'in', meetingIdOf(trx, termin))
      .execute();
  });
}

function updateNotes(db: Db, notes: string, actor: string) {
  return db
    .updateTable('gruppenstunde.meeting')
    .set({ notes, updated_by: actor, updated_at: sql<Date>`SYSUTCDATETIME()` })
    .output('inserted.version');
}

/**
 * Saves what the group did. `etag` is the version the editor loaded, `null` if the Termin did
 * not exist then; without one the notes are only written while nobody else has written any.
 * Returns the new version.
 */
export async function saveNotes(
  termin: Termin,
  notes: string,
  etag: string | null,
  actor: string
): Promise<string> {
  const updated =
    etag === null
      ? await withMeeting(termin, actor, (trx, meeting) =>
          updateNotes(trx, notes, actor)
            .where('id', '=', meeting.id)
            .where('notes', '=', '')
            .executeTakeFirst()
        )
      : await updateNotes(getDb(), notes, actor)
          .where('stufe', '=', termin.stufe)
          .where('date', '=', termin.date)
          .where('version', '=', requireRowversion(etag))
          .executeTakeFirst();
  if (!updated) throw new VersionConflictError();
  return toVersion(updated.version);
}

/**
 * Marks the Gruppenstunde as cancelled, which removes its attendance, or as held again.
 * `etag` is the version the page loaded, as for `saveNotes`, so the page cannot keep editing
 * notes that someone else changed meanwhile. Cancelling also refuses when the attendance
 * differs from the `entries` the leader agreed to delete, as entries do not change the
 * version. Returns the new version of the Termin.
 */
export async function setCancelled(
  termin: Termin,
  { cancelled, etag, entries }: CancelledInput,
  actor: string
): Promise<string> {
  return withMeeting(termin, actor, async (trx, meeting) => {
    if (cancelled) {
      const { count } = await trx
        .selectFrom('gruppenstunde.attendance')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('meeting_id', '=', meeting.id)
        .where('absent', '=', false)
        .executeTakeFirstOrThrow();
      if (Number(count) !== entries) throw new VersionConflictError();
    }
    const query = trx
      .updateTable('gruppenstunde.meeting')
      .set({ cancelled, updated_by: actor, updated_at: sql<Date>`SYSUTCDATETIME()` })
      .output('inserted.version')
      .where('id', '=', meeting.id);
    const updated = await (
      etag === null
        ? query.where('notes', '=', '')
        : query.where('version', '=', requireRowversion(etag))
    ).executeTakeFirst();
    if (!updated) throw new VersionConflictError();
    if (cancelled) {
      await trx
        .deleteFrom('gruppenstunde.attendance')
        .where('meeting_id', '=', meeting.id)
        .execute();
    }
    return toVersion(updated.version);
  });
}

/**
 * Deletes only the loaded notes version and attendance state, under the per-Termin lock.
 * A Termin that is already gone is fine.
 */
export async function deleteMeeting(
  termin: Termin,
  etag: string | undefined,
  attendance: string
): Promise<void> {
  const version = requireRowversion(etag);
  await inTransaction(async (trx) => {
    await lockResource(trx, `gruppenstunde:${termin.stufe}:${termin.date}`);
    const record = await getMeetingRecord(termin, trx);
    if (record.etag === null) return;
    const snapshot = attendanceSnapshot({
      ...record,
      children: [
        ...record.presentIds.map((id) => ({ id, status: 'anwesend' as const })),
        ...record.excusedIds.map((id) => ({ id, status: 'entschuldigt' as const })),
      ],
    });
    if (snapshot !== attendance) throw new VersionConflictError();
    const result = await trx
      .deleteFrom('gruppenstunde.meeting')
      .where('stufe', '=', termin.stufe)
      .where('date', '=', termin.date)
      .where('version', '=', version)
      .executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) throw new VersionConflictError();
  });
}

// --- CampFlow ---

const MEMBER_PERSONS = '/lists/member/persons';

/** A child of the CampFlow member list. */
export interface Child {
  id: string;
  firstName: string;
  lastName: string;
  stufen: string[];
}

/** The child of a CampFlow person; `undefined` unless they are a current member of a Stufe. */
function toChild(id: string, person: CampflowPerson, today: string): Child | undefined {
  if (typeof person.join_date === 'string' && person.join_date > today) return undefined;
  const member = toStufenMember(person, today);
  if (!member) return undefined;
  return { id, firstName: member.firstName, lastName: member.lastName, stufen: member.stufen };
}

/** Current members of the CampFlow member list that belong to a Stufe. */
export async function getChildren(now: Date = new Date()): Promise<Child[]> {
  const persons = await getCampflowMembers();
  const today = dateToLocalParts(now).date;
  return persons.flatMap((person) => {
    const child = typeof person.id === 'string' ? toChild(person.id, person, today) : undefined;
    return child ? [child] : [];
  });
}

/** Whether the person is a current child of the member list; loads only that person. */
export async function isCurrentChild(personId: string, now: Date = new Date()): Promise<boolean> {
  try {
    const person = await campflowGet<CampflowPerson>(
      `${MEMBER_PERSONS}/${encodeURIComponent(personId)}`
    );
    return toChild(personId, person, dateToLocalParts(now).date) !== undefined;
  } catch (error: unknown) {
    if (error instanceof CampflowError && error.status === 404) return false;
    throw error;
  }
}

// --- Suggested Stufe ---

/** Words of a name or login for a loose comparison („Jörg Müller-Lüdenscheidt“ → joerg, …). */
export function nameWords(name: string): string[] {
  return name
    .toLocaleLowerCase('de')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z]+/)
    .filter((word) => word.length > 0);
}

/**
 * The Stufen the logged-in person leads according to the list „Leitende & Teams“, matched
 * loosely by name: every word of the display name, or of the login before the `@`
 * (`vorname.nachname@…`), has to appear in the name of the Leitende. Only a suggestion, as
 * people help out in other Stufen; everyone may record every Stufe.
 */
export function ownStufen(
  login: string,
  displayName: string | undefined,
  leitende: Leitende[]
): string[] {
  const candidates = [displayName ?? '', login.split('@')[0]]
    .map(nameWords)
    .filter((words) => words.length >= 2);
  const matches = leitende.filter((person) => {
    const words = new Set(nameWords(person.name));
    return candidates.some((candidate) => candidate.every((word) => words.has(word)));
  });
  const teams = new Set(matches.flatMap((person) => person.teams));
  return STUFEN.filter((stufe) => teams.has(stufe));
}
