import assert from 'node:assert/strict';
import { HttpRequest } from '@azure/functions';
import * as travel from '../lib/travel-times';
import { GetInternNikolausFahrtEndpoint } from '../endpoints/intern-nikolaus-fahrt';
import { dbTest } from './fixtures/database';
import { insertBooking, insertDispo } from './fixtures/nikolaus-data';

const DATE = '2026-12-05';

function request(): HttpRequest {
  return new HttpRequest({
    method: 'GET',
    url: `https://example.test/api/intern/nikolaus/fahrt?date=${DATE}`,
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
  // Not saved: estimated back to the base, a positive number of minutes
  assert.ok((routes.A[1].driveToNextMinutes ?? 0) > 0);
  assert.equal(routes.B[0].driveToNextMinutes, 4);
  // Only the route with a gap is estimated, never via the routing service
  assert.equal(matrix.mock.callCount(), 1);
  assert.equal(matrix.mock.calls[0].arguments[1]?.estimateOnly, true);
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
    // X → Y was 3 minutes; X → Z is estimated anew, the last one keeps its way back
    assert.notEqual(routes.A[0].driveToNextMinutes, 3);
    assert.ok((routes.A[0].driveToNextMinutes ?? 0) > 0);
    assert.equal(routes.A[1].driveToNextMinutes, 20);
    assert.notEqual(routes.B[0].driveToNextMinutes, 4);
  }
);
