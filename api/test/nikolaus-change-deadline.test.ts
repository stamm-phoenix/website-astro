import assert from 'node:assert/strict';
import { getBooking, rescheduleBooking } from '../lib/nikolaus-bookings';
import { updateBookingDetails } from '../lib/nikolaus-booking-details';
import { cancelBooking } from '../lib/nikolaus-booking-changes';
import { ChangeDeadlinePassedError } from '../lib/nikolaus-change-deadline';
import { findNikolausSlot } from '../lib/nikolaus-config';
import { dbTest } from './fixtures/database';
import { FAMILY, insertBooking } from './fixtures/nikolaus-data';
import { TEST_SETTINGS, updateNikolausSettings } from './fixtures/nikolaus-settings';

const SLOT = '2026-12-05T17:00';
// 24 hours before 17:00 local time is 2026-12-04T16:00Z, so this is still in time
const EARLY = new Date('2026-12-04T10:00:00Z');
const FAMILY_CHANGE = { enforceDeadline: true };

/** The Steuerung moved the deadline after the request had checked it with the old settings. */
dbTest(
  'a family change after the deadline from the settings under the lock is refused',
  async () => {
    const { booking } = await insertBooking(SLOT);
    await updateNikolausSettings({ changeDeadlineHours: 48 });
    const other = findNikolausSlot(`2026-12-06T17:00`, TEST_SETTINGS)!;

    await assert.rejects(cancelBooking(booking, EARLY, FAMILY_CHANGE), ChangeDeadlinePassedError);
    await assert.rejects(
      updateBookingDetails(booking, { ...FAMILY, notes: 'neu' }, EARLY, undefined, FAMILY_CHANGE),
      ChangeDeadlinePassedError
    );
    await assert.rejects(
      rescheduleBooking(booking, other, EARLY, FAMILY_CHANGE),
      ChangeDeadlinePassedError
    );
    const stored = await getBooking(booking.id);
    assert.equal(stored?.status, 'Bestaetigt');
    assert.equal(stored?.slotKey, SLOT);
  }
);

dbTest('the team and a change in time are not bound by the family deadline', async () => {
  const first = await insertBooking(SLOT);
  await updateNikolausSettings({ changeDeadlineHours: 48 });
  // The team cancels without the option, whatever the deadline says
  await cancelBooking(first.booking, EARLY);
  assert.equal((await getBooking(first.booking.id))?.status, 'Storniert');

  await updateNikolausSettings({ changeDeadlineHours: 24 });
  const second = await insertBooking(SLOT);
  await cancelBooking(second.booking, EARLY, FAMILY_CHANGE);
  assert.equal((await getBooking(second.booking.id))?.status, 'Storniert');
});
