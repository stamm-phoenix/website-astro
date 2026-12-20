import { RecordNotFoundError, inTransaction, lockResource, parseId } from './db';
import type { NikolausBooking } from './nikolaus-booking-rows';
import { activeByEmail, loadBooking, normalizeEmail, updateBooking } from './nikolaus-bookings';
import { detailColumns, locate } from './nikolaus-booking-rows';
import { assertBeforeChangeDeadline } from './nikolaus-change-deadline';
import type { FamilyChange } from './nikolaus-change-deadline';
import { CAPACITY_LOCK } from './nikolaus-settings';
import { assertDayUnlocked } from './nikolaus-day-lock';
import type { NikolausBookingDetails } from './nikolaus-validation';

// Changes of the details of a booking, by the family on its management page or by the team in
// the Leitendenbereich. Moved out of `nikolaus-bookings.ts`, which is far above the size limit.

/** Another active booking already uses the new e-mail address. */
export class BookingEmailExistsError extends Error {
  constructor() {
    super('Für diese E-Mail-Adresse gibt es bereits einen anderen Termin.');
    this.name = 'BookingEmailExistsError';
  }
}

/**
 * Updates the details of a booking; the address is located again if it changed.
 * @param tokenHash Replaces the management token in the same write, so the previous link stops
 *   working, e.g. when the team corrects the e-mail address.
 */
export async function updateBookingDetails(
  booking: NikolausBooking,
  details: NikolausBookingDetails,
  clock?: Date,
  tokenHash?: string,
  { enforceDeadline = false }: FamilyChange = {}
): Promise<NikolausBooking> {
  const now = clock ?? new Date();
  const addressChanged =
    details.street !== booking.street ||
    details.postalCode !== booking.postalCode ||
    details.city !== booking.city;
  const geo = addressChanged ? await locate(details) : {};
  const id = parseId(booking.id);
  if (id === undefined) throw new RecordNotFoundError();

  return inTransaction(async (trx) => {
    // The address and the number of children shape the route of the day. Under the lock of the
    // bookings, which locking a day takes too
    await lockResource(trx, CAPACITY_LOCK);
    if (enforceDeadline) await assertBeforeChangeDeadline(trx, booking, clock);
    await assertDayUnlocked(booking.slotKey.slice(0, 10), trx);
    if (normalizeEmail(details.email) !== normalizeEmail(booking.email)) {
      if (await activeByEmail(trx, details.email, now, { id })) {
        throw new BookingEmailExistsError();
      }
    }
    await updateBooking(trx, booking.id, booking.etag, {
      ...detailColumns(details),
      ...geo,
      // A new link after a new e-mail address: no cooldown, so the family can request one at once
      ...(tokenHash ? { token_hash: tokenHash, link_sent_at: null } : {}),
      changed_at: now,
    });
    const updated = await loadBooking(trx, id);
    if (!updated) throw new RecordNotFoundError();
    return updated;
  });
}
