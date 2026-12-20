import { getDb, inTransaction, lockResource } from './db';
import type { Db } from './db';
import { getBooking, updateBooking } from './nikolaus-bookings';
import type { NikolausBooking } from './nikolaus-booking-rows';
import { assertDayUnlocked } from './nikolaus-day-lock';
import { assertBeforeChangeDeadline } from './nikolaus-change-deadline';
import type { FamilyChange } from './nikolaus-change-deadline';
import { CAPACITY_LOCK } from './nikolaus-settings';

/**
 * Changes of a booking that its locked visit day refuses (`nikolaus-day-lock.ts`): cancelling,
 * confirming and the internal tags.
 */

/**
 * Writes a change of a booking only while its day is not locked. Under the lock of the bookings,
 * which locking a day takes too, so the day cannot be locked between the check and the write.
 */
async function writeUnlocked(
  date: string,
  write: (db: Db) => Promise<void>,
  deadlineOf?: { booking: NikolausBooking; now?: Date }
): Promise<void> {
  await inTransaction(async (trx) => {
    await lockResource(trx, CAPACITY_LOCK);
    if (deadlineOf) await assertBeforeChangeDeadline(trx, deadlineOf.booking, deadlineOf.now);
    await assertDayUnlocked(date, trx);
    await write(trx);
  });
}

/**
 * Replaces the internal tags of a booking. With the visit day, refused while the day is locked:
 * the tags decide which team may visit the family.
 */
export async function setBookingTags(
  id: string,
  tags: string[],
  etag: string,
  date?: string
): Promise<void> {
  const write = (db: Db) => updateBooking(db, id, etag, { internal_tags: JSON.stringify(tags) });
  await (date ? writeUnlocked(date, write) : write(getDb()));
}

/** Cancels a booking and records when it was changed. */
export async function cancelBooking(
  booking: NikolausBooking,
  clock?: Date,
  { enforceDeadline = false }: FamilyChange = {}
): Promise<void> {
  const now = clock ?? new Date();
  await writeUnlocked(
    booking.slotKey.slice(0, 10),
    (db) => updateBooking(db, booking.id, booking.etag, { status: 'Storniert', changed_at: now }),
    enforceDeadline ? { booking, now: clock } : undefined
  );
}

/** Confirms only the reservation version that was loaded by the caller. */
export async function confirmBooking(
  booking: NikolausBooking,
  now: Date = new Date()
): Promise<NikolausBooking> {
  await writeUnlocked(booking.slotKey.slice(0, 10), (db) =>
    updateBooking(db, booking.id, booking.etag, { status: 'Bestaetigt', confirmed_at: now })
  );
  return (await getBooking(booking.id)) ?? { ...booking, status: 'Bestaetigt', confirmedAt: now };
}
