import { getDb, parseId } from './db';
import type { Db } from './db';
import { mapBooking } from './nikolaus-bookings';
import type { NikolausBooking } from './nikolaus-bookings';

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
