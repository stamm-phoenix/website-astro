import assert from 'node:assert/strict';
import { findBookingByToken } from '../lib/nikolaus-bookings';
import { getBlockingBookings, getConfirmedBookingTags } from '../lib/nikolaus-bookings-day';
import { dbTest } from './fixtures/database';
import { insertBooking } from './fixtures/nikolaus-data';

const DATE = '2026-12-05';

dbTest('a token finds exactly its booking and an empty or unknown one finds none', async () => {
  const first = await insertBooking(`${DATE}T17:00`);
  const second = await insertBooking(`${DATE}T17:30`);
  assert.equal((await findBookingByToken(first.token))?.id, first.booking.id);
  assert.equal((await findBookingByToken(second.token))?.id, second.booking.id);
  assert.equal(await findBookingByToken(''), undefined);
  assert.equal(await findBookingByToken('unbekannt'), undefined);
});

dbTest('only bookings that take a place are blocking', async () => {
  const now = new Date();
  const confirmed = await insertBooking(`${DATE}T17:00`);
  const pending = await insertBooking(`${DATE}T17:30`, {
    status: 'Ausstehend',
    reserved_until: new Date(now.getTime() + 60_000),
  });
  await insertBooking(`${DATE}T18:00`, {
    status: 'Ausstehend',
    reserved_until: new Date(now.getTime() - 3_600_000),
  });
  await insertBooking(`${DATE}T18:30`, { status: 'Storniert' });

  const blocking = await getBlockingBookings(now);

  assert.deepEqual(
    blocking.map((booking) => booking.id),
    [confirmed.booking.id, pending.booking.id]
  );
});

dbTest('the Einteilung reads slot and tags of confirmed bookings only', async () => {
  const confirmed = await insertBooking(`${DATE}T17:00`, { internal_tags: '["Hund"]' });
  await insertBooking(`${DATE}T17:30`, { status: 'Storniert', internal_tags: '["Katze"]' });

  const tags = await getConfirmedBookingTags();

  assert.deepEqual(
    [...tags],
    [[confirmed.booking.id, { slotKey: `${DATE}T17:00`, internalTags: ['Hund'] }]]
  );
});
