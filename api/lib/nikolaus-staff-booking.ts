import { randomBytes } from 'node:crypto';
import { inTransaction, lockResource } from './db';
import type { NikolausSlotDefinition } from './nikolaus-config';
import {
  activeByEmail,
  countBlocking,
  currentSlot,
  findActiveBookingByEmail,
  loadBooking,
} from './nikolaus-bookings';
import { ceilToMinute, detailColumns, locate, slotColumns } from './nikolaus-booking-rows';
import type { NikolausBooking } from './nikolaus-booking-rows';
import { getDayLock } from './nikolaus-day-lock';
import { CAPACITY_LOCK } from './nikolaus-settings';
import { hashToken } from './nikolaus-token';
import type { NikolausBookingDetails } from './nikolaus-validation';

export type StaffBookingResult =
  | { ok: true; booking: NikolausBooking; token: string }
  | { ok: false; reason: 'SLOT_FULL' | 'EMAIL_EXISTS' | 'DAY_LOCKED' };

/**
 * Enters a booking on behalf of the team, e.g. after a phone call: it is confirmed at once, so the
 * family confirms nothing. Unlike the online booking it is allowed after the change deadline and
 * on the visit day itself, but a locked day takes no booking, the slot must have a free team and
 * the e-mail address no other active booking. Checked and written in one transaction.
 */
export async function createStaffBooking(
  details: NikolausBookingDetails,
  slot: NikolausSlotDefinition,
  now: Date = new Date()
): Promise<StaffBookingResult> {
  // Answer quickly without geocoding if the address is already taken
  if (await findActiveBookingByEmail(details.email, undefined, now)) {
    return { ok: false, reason: 'EMAIL_EXISTS' };
  }

  const geo = await locate(details);
  const token = randomBytes(32).toString('base64url');

  return inTransaction(async (trx) => {
    await lockResource(trx, CAPACITY_LOCK);
    if (await activeByEmail(trx, details.email, now)) {
      return { ok: false, reason: 'EMAIL_EXISTS' } as const;
    }
    if (await getDayLock(slot.date, trx)) return { ok: false, reason: 'DAY_LOCKED' } as const;
    const capacity = (await currentSlot(trx, slot.key))?.capacity ?? 0;
    if ((await countBlocking(trx, slot.key, now)) >= capacity) {
      return { ok: false, reason: 'SLOT_FULL' } as const;
    }
    const inserted = await trx
      .insertInto('nikolaus.booking')
      .values({
        ...slotColumns(slot.key),
        ...detailColumns(details),
        ...geo,
        status: 'Bestaetigt',
        token_hash: hashToken(token),
        confirmed_at: now,
        link_sent_at: ceilToMinute(now),
      })
      .output(['inserted.id'])
      .executeTakeFirstOrThrow();
    const booking = await loadBooking(trx, inserted.id);
    if (!booking) throw new Error('The new Nikolaus booking could not be read back');
    return { ok: true, booking, token } as const;
  });
}
