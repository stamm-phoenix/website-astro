import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import { CancelNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-cancel';
import { UpdateNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-update';
import { setupSharedState } from './fixtures/shared-state';
import {
  getDispoRows,
  getDispoVersion,
  saveDispo,
  setDispoVisited,
} from '../lib/nikolaus-dispo-list';
import type { DispoEntry } from '../lib/nikolaus-dispo-list';
import {
  DayLockedError,
  deleteDayLocks,
  getDayLock,
  getLockedDays,
  setDayLock,
} from '../lib/nikolaus-day-lock';
import {
  cancelBooking,
  getBooking,
  getSlotAvailability,
  rescheduleBooking,
} from '../lib/nikolaus-bookings';
import { getNikolausSlots } from '../lib/nikolaus-config';
import {
  getEinteilungRows,
  getEinteilungVersion,
  saveEinteilung,
} from '../lib/nikolaus-einteilung-list';
import { deleteHelper, getHelper, updateHelper } from '../lib/nikolaus-helfende-list';
import { dbTest } from './fixtures/database';
import { FAMILY, insertBooking, insertHelper } from './fixtures/nikolaus-data';
import { TEST_SETTINGS } from './fixtures/nikolaus-settings';

const DATE = '2026-12-05';
const OTHER_DATE = '2026-12-06';
const EMPTY = getDispoVersion([]);
const NOW = new Date('2026-12-01T12:00:00Z');

function entry(bookingId: string, order: number, team = 'A'): DispoEntry {
  return {
    bookingId,
    team,
    order,
    slotKey: `${DATE}T17:00`,
    plannedArrival: `17:${String(order).padStart(2, '0')}`,
    fixed: false,
  };
}

function post(personId: string, date = DATE, team = 'A') {
  return { personId, date, team, role: 'Nikolaus' as const, fixed: false };
}

dbTest('a locked day keeps its Dispo until it is unlocked; check-offs still work', async () => {
  const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
  const second = (await insertBooking(`${DATE}T17:00`)).booking.id;
  await saveDispo(DATE, [entry(first, 1), entry(second, 2)], EMPTY);
  const saved = await getDispoRows(DATE);

  const lock = await setDayLock(DATE, true, 'Nico', new Date('2026-12-05T15:00:00.000Z'));
  assert.deepEqual(lock, { by: 'Nico', at: '2026-12-05T15:00:00.000Z' });
  // Locking again keeps who locked it first
  assert.deepEqual(await setDayLock(DATE, true, 'Anna'), lock);
  assert.equal(await getDayLock(OTHER_DATE), null);
  assert.deepEqual([...(await getLockedDays())], [DATE]);

  await assert.rejects(
    saveDispo(DATE, [entry(second, 1), entry(first, 2)], getDispoVersion(saved)),
    DayLockedError
  );
  // Saving the same plan again (a retry) still answers
  await saveDispo(DATE, [entry(first, 1), entry(second, 2)], getDispoVersion(saved));

  const visited = await setDispoVisited(saved[0], true, '2026-12-05T16:10:00.000Z');
  assert.equal(visited.visited, true);

  assert.equal(await setDayLock(DATE, false, 'Nico'), null);
  assert.equal(await getDayLock(DATE), null);
  await saveDispo(DATE, [entry(first, 1), entry(second, 2, 'B')], getDispoVersion(saved));
  assert.equal((await getDispoRows(DATE)).find((row) => row.bookingId === second)?.team, 'B');
});

dbTest('a locked day takes no bookings and keeps the ones it has', async () => {
  const [slot] = getNikolausSlots(TEST_SETTINGS);
  const other = getNikolausSlots(TEST_SETTINGS).find((s) => s.date === OTHER_DATE)!;
  const { booking } = await insertBooking(slot.key);
  const { booking: elsewhere } = await insertBooking(other.key);
  await setDayLock(DATE, true, 'Nico');

  const availability = await getSlotAvailability(TEST_SETTINGS, NOW);
  assert.ok(
    availability.filter((s) => s.date === DATE).every((s) => s.closed && s.available === 0)
  );
  assert.ok(availability.some((s) => s.date === OTHER_DATE && s.available > 0));

  // Neither out of the locked day nor into it
  assert.deepEqual(await rescheduleBooking(booking, other, NOW), {
    ok: false,
    reason: 'DAY_LOCKED',
  });
  assert.deepEqual(await rescheduleBooking(elsewhere, slot, NOW), {
    ok: false,
    reason: 'DAY_LOCKED',
  });
  await assert.rejects(cancelBooking(booking), DayLockedError);
  assert.equal((await getBooking(booking.id))?.status, booking.status);
  await cancelBooking(elsewhere);
});

dbTest('a locked day keeps its Einteilung and the ticks of its helpers', async () => {
  const anna = await insertHelper({
    name: 'Anna',
    availability: { [DATE]: ['Nikolaus'], [OTHER_DATE]: ['Nikolaus'] },
  });
  const ben = await insertHelper({ name: 'Ben', availability: { [DATE]: ['Nikolaus'] } });
  await saveEinteilung([post(anna)], getEinteilungVersion([]));
  await setDayLock(DATE, true, 'Nico');
  const version = getEinteilungVersion(await getEinteilungRows());

  await assert.rejects(saveEinteilung([post(anna), post(ben, DATE, 'B')], version), DayLockedError);
  // Other days can still be planned
  await saveEinteilung([post(anna), post(anna, OTHER_DATE)], version);

  const helper = (await getHelper(anna))!;
  await assert.rejects(
    updateHelper(anna, { ...helper, availability: { [OTHER_DATE]: ['Nikolaus'] } }, helper.etag),
    DayLockedError
  );
  await updateHelper(anna, { ...helper, availability: { [DATE]: ['Nikolaus'] } }, helper.etag);
  await assert.rejects(
    insertHelper({ name: 'Cleo', availability: { [DATE]: ['Nikolaus'] } }),
    DayLockedError
  );
  await assert.rejects(deleteHelper(ben), DayLockedError);
});

dbTest('the locks of all days are deleted together', async () => {
  await setDayLock(DATE, true, 'Nico');
  await setDayLock(OTHER_DATE, true, 'Nico');
  assert.equal(await deleteDayLocks(), 2);
  assert.equal(await getDayLock(DATE), null);
  assert.equal(await deleteDayLocks(), 0);
});

function manage(body: unknown): HttpRequest {
  return new HttpRequest({
    method: 'POST',
    url: 'http://localhost/api/nikolaus/manage/test',
    body: { string: JSON.stringify(body) },
  });
}

function context(t: TestContext): InvocationContext {
  const result = new InvocationContext();
  t.mock.method(result, 'log', () => undefined);
  t.mock.method(result, 'error', () => undefined);
  return result;
}

dbTest('families cannot cancel or change a booking of a locked day online', async (t) => {
  setupSharedState(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const [slot] = getNikolausSlots(TEST_SETTINGS);
  const { booking, token } = await insertBooking(slot.key);
  await setDayLock(DATE, true, 'Nico');

  for (const [handler, body] of [
    [CancelNikolausBookingEndpoint, { token, etag: booking.etag }],
    [
      UpdateNikolausBookingEndpoint,
      { ...FAMILY, email: 'neu@example.test', token, etag: booking.etag },
    ],
  ] as const) {
    const response = await handler(manage(body), context(t));
    assert.equal(response.status, 403);
    assert.match(String((response.jsonBody as { message: string }).message), /fertig geplant/);
  }
  assert.equal((await getBooking(booking.id))?.status, booking.status);
});
