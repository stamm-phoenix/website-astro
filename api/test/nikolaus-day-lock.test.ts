import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import { CancelNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-cancel';
import { ConfirmNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-confirm';
import { NikolausDispoLock } from '../endpoints/intern-nikolaus-dispo';
import * as geocoding from '../lib/geocoding';
import { loadNikolausSettings, saveNikolausSettings } from '../lib/nikolaus-settings';
import { UpdateNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-update';
import { RescheduleNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-reschedule';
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
  createBooking,
  getBooking,
  getSlotAvailability,
  rescheduleBooking,
} from '../lib/nikolaus-bookings';
import { cancelBooking, setBookingTags } from '../lib/nikolaus-booking-changes';
import { getNikolausSlots } from '../lib/nikolaus-config';
import {
  getEinteilungRows,
  getEinteilungVersion,
  saveEinteilung,
} from '../lib/nikolaus-einteilung-list';
import { deleteHelper, getHelper, updateHelper } from '../lib/nikolaus-helfende-list';
import { dbTest } from './fixtures/database';
import { FAMILY, insertBooking, insertDispo, insertHelper } from './fixtures/nikolaus-data';
import { assertDayLockable } from '../lib/nikolaus-day-lock-check';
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

  // A change of the locked day is refused, as a whole
  await assert.rejects(
    saveEinteilung([post(ben, DATE, 'B'), post(anna, OTHER_DATE)], version),
    DayLockedError
  );
  // Sending the locked day as saved plans the other days
  await saveEinteilung([post(anna), post(anna, OTHER_DATE)], version);
  assert.deepEqual(
    (await getEinteilungRows()).map((row) => [row.date, row.personId, row.team]),
    [
      [DATE, anna, 'A'],
      [OTHER_DATE, anna, 'A'],
    ]
  );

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
    [
      RescheduleNikolausBookingEndpoint,
      {
        token,
        etag: booking.etag,
        slot: getNikolausSlots(TEST_SETTINGS).find((s) => s.date === OTHER_DATE)!.key,
      },
    ],
  ] as const) {
    const response = await handler(manage(body), context(t));
    assert.equal(response.status, 403);
    assert.match(String((response.jsonBody as { message: string }).message), /fertig geplant/);
  }
  assert.equal((await getBooking(booking.id))?.status, booking.status);
});

dbTest('a locked day takes no new booking, confirmation or tags', async (t) => {
  setupSharedState(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(geocoding, 'geocodeAddress', async () => ({ found: false }));
  const [slot] = getNikolausSlots(TEST_SETTINGS);
  const { booking: pending, token } = await insertBooking(slot.key, {
    status: 'Ausstehend',
    reserved_until: new Date('2026-12-01T14:00:00Z'),
    confirmed_at: null,
  });
  await setDayLock(DATE, true, 'Nico');

  assert.deepEqual(
    await createBooking({ ...FAMILY, email: 'neu@example.test' }, slot, TEST_SETTINGS, NOW),
    { ok: false, reason: 'DAY_LOCKED' }
  );
  const confirmed = await ConfirmNikolausBookingEndpoint(
    manage({ token, etag: pending.etag }),
    context(t)
  );
  assert.equal(confirmed.status, 409);
  assert.equal((confirmed.jsonBody as { code: string }).code, 'BOOKING_CLOSED');
  assert.equal((await getBooking(pending.id))?.status, 'Ausstehend');
  await assert.rejects(setBookingTags(pending.id, ['Neu'], pending.etag, DATE), DayLockedError);
});

dbTest('the Steuerung keeps the times and teams of a locked day', async () => {
  await setDayLock(DATE, true, 'Nico');
  const stored = await loadNikolausSettings();
  const days = stored.settings.days;
  for (const changed of [
    days.map((day) => (day.date === DATE ? { ...day, start: '18:00' } : day)),
    days.map((day) => (day.date === DATE ? { ...day, teams: day.teams + 1 } : day)),
    days.filter((day) => day.date !== DATE),
  ]) {
    await assert.rejects(
      saveNikolausSettings({ ...stored.settings, days: changed }, stored.etag, 'test', NOW),
      DayLockedError
    );
  }
  // Other settings still change
  await saveNikolausSettings({ ...stored.settings, maintenance: true }, stored.etag, 'test', NOW);
});

dbTest('locking a day needs a yes or no and the Dispo the leader saw', async (t) => {
  const request = (body: unknown) =>
    new HttpRequest({
      method: 'PUT',
      url: `http://localhost/api/intern/pflege/nikolaus-dispo/sperre?date=${DATE}`,
      headers: {
        'x-ms-client-principal': Buffer.from(
          JSON.stringify({
            identityProvider: 'aad',
            userId: 'staff-test',
            userDetails: 'nico@example.test',
            userRoles: ['authenticated', 'team_leitende'],
          })
        ).toString('base64'),
      },
      body: { string: JSON.stringify(body) },
    });
  const message = (response: { jsonBody?: unknown }) =>
    String((response.jsonBody as { message: string }).message);
  assert.equal((await NikolausDispoLock(request({ locked: 'ja' }), context(t))).status, 400);
  assert.equal((await NikolausDispoLock(request({ locked: true }), context(t))).status, 400);

  const { booking } = await insertBooking(`${DATE}T17:00`);
  await saveDispo(DATE, [entry(booking.id, 1)], EMPTY);
  const saved = getDispoVersion(await getDispoRows(DATE));
  // A Dispo changed since it was loaded is not frozen
  const stale = await NikolausDispoLock(request({ locked: true, version: EMPTY }), context(t));
  assert.equal(stale.status, 423);
  assert.match(message(stale), /inzwischen geändert/);
  assert.equal(await getDayLock(DATE), null);

  const locked = await NikolausDispoLock(request({ locked: true, version: saved }), context(t));
  assert.equal(locked.status, 200);
  assert.equal((locked.jsonBody as { lock: { by: string } }).lock.by, 'Nico');
});

dbTest('a day whose plans use a removed team cannot be locked', async () => {
  const { booking } = await insertBooking(`${DATE}T17:00`);
  // Team C is not offered on DATE (two teams); left over e.g. after the Steuerung changed
  await insertDispo(booking.id, DATE, { team: 'C' });
  const version = getDispoVersion(await getDispoRows(DATE));
  await assert.rejects(
    setDayLock(DATE, true, 'Nico', new Date(), (trx) => assertDayLockable(trx, DATE, version)),
    /Team C gibt es an diesem Tag nicht mehr/
  );
  assert.equal(await getDayLock(DATE), null);
});
