import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { HttpRequest } from '@azure/functions';
import * as travel from '../lib/travel-times';
import { GetInternNikolausFahrtEndpoint } from '../endpoints/intern-nikolaus-fahrt';
import { getDispoRows, getDispoVersion, saveDispo } from '../lib/nikolaus-dispo-list';
import { setDayLock } from '../lib/nikolaus-day-lock';
import { GetInternNikolausDispoEndpoint } from '../endpoints/intern-nikolaus-dispo';
import * as driveFill from '../lib/nikolaus-dispo-drive-fill';
import { updateNikolausSettings } from './fixtures/nikolaus-settings';
import { dbTest } from './fixtures/database';
import { insertBooking, insertDispo } from './fixtures/nikolaus-data';

const DATE = '2026-12-05';

function request(page = 'fahrt'): HttpRequest {
  return new HttpRequest({
    method: 'GET',
    url: `https://example.test/api/intern/nikolaus/${page}?date=${DATE}`,
    headers: {
      'x-ms-client-principal': Buffer.from(
        JSON.stringify({
          identityProvider: 'aad',
          userId: 'staff-test',
          userDetails: 'staff@example.test',
          userRoles: ['authenticated', 'team_leitende'],
        })
      ).toString('base64'),
    },
  });
}

interface Stop {
  bookingId: string;
  driveToNextMinutes: number | null;
}

dbTest('the Fahrt shows the drives the Dispo saved and only estimates missing ones', async (t) => {
  const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
  const second = (await insertBooking(`${DATE}T17:30`, { latitude: 47.9 })).booking.id;
  const other = (await insertBooking(`${DATE}T17:00`)).booking.id;
  // Saved in the opposite order to the route, which follows `order`
  await insertDispo(second, DATE, { order: 2, slotKey: `${DATE}T17:30` });
  await insertDispo(first, DATE, { order: 1, driveToNext: 9 });
  await insertDispo(other, DATE, { team: 'B', driveToNext: 4 });
  const matrix = t.mock.method(travel, 'getTravelMatrix');

  const response = await GetInternNikolausFahrtEndpoint(request());

  assert.equal(response.status, 200);
  const routes = (response.jsonBody as { routes: Record<string, Stop[]> }).routes;
  assert.deepEqual(
    routes.A.map((stop) => stop.bookingId),
    [first, second]
  );
  assert.equal(routes.A[0].driveToNextMinutes, 9);
  // The way back after the last visit is always estimated, also where a drive was saved
  assert.ok((routes.A[1].driveToNextMinutes ?? 0) > 0);
  assert.ok((routes.B[0].driveToNextMinutes ?? 0) > 0);
  assert.notEqual(routes.B[0].driveToNextMinutes, 4);
  // Estimated per route, never via the routing service
  assert.equal(matrix.mock.callCount(), 2);
  for (const call of matrix.mock.calls) assert.equal(call.arguments[1]?.estimateOnly, true);
});

dbTest(
  'a visit that dropped out of the route does not leave its drive with the neighbour',
  async () => {
    const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
    const gone = (await insertBooking(`${DATE}T17:30`, { status: 'Storniert' })).booking.id;
    const last = (await insertBooking(`${DATE}T18:00`, { latitude: 47.95 })).booking.id;
    const lonely = (await insertBooking(`${DATE}T17:00`)).booking.id;
    const goneLast = (await insertBooking(`${DATE}T17:30`, { status: 'Storniert' })).booking.id;
    await insertDispo(first, DATE, { order: 1, driveToNext: 3 });
    await insertDispo(gone, DATE, { order: 2, driveToNext: 15, slotKey: `${DATE}T17:30` });
    await insertDispo(last, DATE, { order: 3, driveToNext: 20, slotKey: `${DATE}T18:00` });
    // Team B: its last visit was cancelled, so the drive of the one before is not the way back
    await insertDispo(lonely, DATE, { team: 'B', order: 1, driveToNext: 4 });
    await insertDispo(goneLast, DATE, {
      team: 'B',
      order: 2,
      driveToNext: 6,
      slotKey: `${DATE}T17:30`,
    });

    const response = await GetInternNikolausFahrtEndpoint(request());
    const routes = (response.jsonBody as { routes: Record<string, Stop[]> }).routes;

    assert.deepEqual(
      routes.A.map((stop) => stop.bookingId),
      [first, last]
    );
    // X → Y was 3 minutes; X → Z is estimated anew, the way back too
    assert.notEqual(routes.A[0].driveToNextMinutes, 3);
    assert.ok((routes.A[0].driveToNextMinutes ?? 0) > 0);
    assert.notEqual(routes.A[1].driveToNextMinutes, 20);
    assert.notEqual(routes.B[0].driveToNextMinutes, 4);
  }
);

dbTest(
  'saving a Dispo keeps its drives; the same plan with drives only fills them in',
  async () => {
    const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
    const second = (await insertBooking(`${DATE}T17:00`)).booking.id;
    const plan = (drive: number | null) => [
      {
        bookingId: first,
        team: 'A',
        order: 1,
        slotKey: `${DATE}T17:00`,
        plannedArrival: '17:00',
        fixed: false,
        driveToNext: drive,
      },
      {
        bookingId: second,
        team: 'A',
        order: 2,
        slotKey: `${DATE}T17:00`,
        plannedArrival: '17:20',
        fixed: false,
        driveToNext: 7,
      },
    ];
    await saveDispo(DATE, plan(null), getDispoVersion([]));
    const before = await getDispoRows(DATE);
    assert.deepEqual(
      before.map((row) => row.driveToNext),
      [null, 7]
    );
    // Saving the same plan with the drives filled in stores them, also on a locked day, and keeps
    // the version, so nobody with the page open gets a conflict
    await setDayLock(DATE, true, 'Nico');
    await saveDispo(DATE, plan(11), 'stale version of an open page');
    const after = await getDispoRows(DATE);
    assert.deepEqual(
      after.map((row) => row.driveToNext),
      [11, 7]
    );
    assert.equal(getDispoVersion(after), getDispoVersion(before));
  }
);

dbTest('opening the Dispo fills in the drives of a Dispo saved without them', async (t) => {
  const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
  const second = (await insertBooking(`${DATE}T17:30`, { latitude: 47.9 })).booking.id;
  await insertDispo(first, DATE, { order: 1 });
  await insertDispo(second, DATE, { order: 2, slotKey: `${DATE}T17:30` });
  const before = getDispoVersion(await getDispoRows(DATE));
  await setDayLock(DATE, true, 'Nico');
  // Real driving times of the day: base, first, second
  t.mock.method(travel, 'getTravelMatrix', async () => ({
    minutes: [
      [0, 5, 6],
      [5, 0, 13.4],
      [6, 13.4, 0],
    ],
    source: 'route' as const,
  }));

  const response = await GetInternNikolausDispoEndpoint(request('dispo'));

  assert.equal(response.status, 200);
  const rows = await getDispoRows(DATE);
  // Only towards a next visit; the plan and its version stay
  assert.deepEqual(
    rows.map((row) => row.driveToNext),
    [13, null]
  );
  assert.equal(getDispoVersion(rows), before);
  assert.equal((response.jsonBody as { version: string }).version, before);
});

dbTest('opening the Dispo keeps estimated driving times out of the saved drives', async (t) => {
  const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
  const second = (await insertBooking(`${DATE}T17:30`, { latitude: 47.9 })).booking.id;
  await insertDispo(first, DATE, { order: 1 });
  await insertDispo(second, DATE, { order: 2, slotKey: `${DATE}T17:30` });
  // E.g. Azure Maps timed out: the air-line estimate must not become a planned drive
  t.mock.method(travel, 'getTravelMatrix', async () => ({
    minutes: [
      [0, 5, 6],
      [5, 0, 13.4],
      [6, 13.4, 0],
    ],
    source: 'estimate' as const,
  }));

  const response = await GetInternNikolausDispoEndpoint(request('dispo'));

  assert.equal(response.status, 200);
  assert.deepEqual(
    (await getDispoRows(DATE)).map((row) => row.driveToNext),
    [null, null]
  );
});

/** Two planned visits without drives and the routed driving times of the day. */
async function legacyDispo(t: TestContext): Promise<void> {
  const first = (await insertBooking(`${DATE}T17:00`)).booking.id;
  const second = (await insertBooking(`${DATE}T17:30`, { latitude: 47.9 })).booking.id;
  await insertDispo(first, DATE, { order: 1 });
  await insertDispo(second, DATE, { order: 2, slotKey: `${DATE}T17:30` });
  t.mock.method(travel, 'getTravelMatrix', async () => ({
    minutes: [
      [0, 5, 6],
      [5, 0, 13.4],
      [6, 13.4, 0],
    ],
    source: 'route' as const,
  }));
}

dbTest('opening the Dispo writes no drives in maintenance mode', async (t) => {
  await legacyDispo(t);
  await updateNikolausSettings({ maintenance: true });

  const response = await GetInternNikolausDispoEndpoint(request('dispo'));

  assert.equal(response.status, 200);
  assert.deepEqual(
    (await getDispoRows(DATE)).map((row) => row.driveToNext),
    [null, null]
  );
});

dbTest('a failure while filling in the drives still opens the Dispo', async (t) => {
  await legacyDispo(t);
  const before = getDispoVersion(await getDispoRows(DATE));
  t.mock.method(driveFill, 'writeDrives', async () => {
    throw new Error('database gone');
  });
  t.mock.method(console, 'warn', () => undefined);

  const response = await GetInternNikolausDispoEndpoint(request('dispo'));

  assert.equal(response.status, 200);
  assert.equal((response.jsonBody as { version: string }).version, before);
  assert.deepEqual(
    (await getDispoRows(DATE)).map((row) => row.driveToNext),
    [null, null]
  );
});
