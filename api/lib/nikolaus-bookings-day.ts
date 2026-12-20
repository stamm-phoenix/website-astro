import { getDb, parseId, parseStringList } from './db';
import type { Db } from './db';
import { blockingAt, mapBooking } from './nikolaus-booking-rows';

import type { NikolausBooking } from './nikolaus-booking-rows';

/** All bookings of one visit day (index `ix_booking_visit_date`), for the pages of a single day. */
export async function getBookingsOfDay(date: string, db: Db = getDb()): Promise<NikolausBooking[]> {
  const rows = await db
    .selectFrom('nikolaus.booking')
    .selectAll()
    .where('visit_date', '=', date)
    .orderBy('id')
    .execute();
  return rows.map(mapBooking);
}

/** The family names of bookings by ID, for saved plan rows whose booking left the day. */
export async function getFamilyNames(ids: string[]): Promise<Map<string, string>> {
  const numeric = ids.flatMap((id) => parseId(id) ?? []);
  if (numeric.length === 0) return new Map();
  const rows = await getDb()
    .selectFrom('nikolaus.booking')
    .select(['id', 'family_name'])
    .where('id', 'in', numeric)
    .execute();
  return new Map(rows.map((row) => [String(row.id), row.family_name]));
}

/** Bookings that take a place right now (confirmed or pending within the hold time). */
export async function getBlockingBookings(
  now: Date = new Date(),
  db: Db = getDb()
): Promise<NikolausBooking[]> {
  const rows = await db
    .selectFrom('nikolaus.booking')
    .selectAll()
    .where(blockingAt(now))
    .orderBy('id')
    .execute();
  return rows.map(mapBooking);
}

/** Slot and internal tags of the confirmed bookings by ID, for the Einteilung. */
export async function getConfirmedBookingTags(
  db: Db = getDb()
): Promise<Map<string, { slotKey: string; internalTags: string[] }>> {
  const rows = await db
    .selectFrom('nikolaus.booking')
    .select(['id', 'slot_key', 'internal_tags'])
    .where('status', '=', 'Bestaetigt')
    .execute();
  return new Map(
    rows.map((row) => [
      String(row.id),
      { slotKey: row.slot_key, internalTags: parseStringList(row.internal_tags) },
    ])
  );
}
