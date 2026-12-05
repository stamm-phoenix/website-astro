import assert from 'node:assert/strict';
import test from 'node:test';
import { drivesFromTravel } from '../lib/nikolaus-dispo-drive-fill';

test('drives go from each visit to the next one of its team, by the order of the plan', () => {
  const rows = [
    { bookingId: 'a', team: 'A', order: 1 },
    { bookingId: 'b', team: 'A', order: 2 },
    { bookingId: 'c', team: 'B', order: 1 },
    // Its next one (order 2) is gone: no drive
    { bookingId: 'd', team: 'B', order: 3 },
    { bookingId: 'e', team: 'B', order: 4 },
  ];
  // Base, then the stops c, b, a, d (not the order of the plan), e unknown
  const travel = [
    [0, 1, 2, 3, 4],
    [1, 0, 7, 8, 9],
    [2, 7, 0, 10.6, 11],
    [3, 8, 10.6, 0, 12],
    [4, 9, 11, 12, 0],
  ];
  const drives = drivesFromTravel(rows, ['c', 'b', 'a', 'd'], travel);
  assert.deepEqual(Object.fromEntries(drives), { a: 11 });
});

test('with the located visits, a drive to or from a visit without an address is left out', () => {
  const rows = [
    { bookingId: 'a', team: 'A', order: 1 },
    { bookingId: 'b', team: 'A', order: 2 },
    { bookingId: 'c', team: 'A', order: 3 },
  ];
  const travel = [
    [0, 1, 2, 3],
    [1, 0, 7, 8],
    [2, 7, 0, 9],
    [3, 8, 9, 0],
  ];
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(Object.fromEntries(drivesFromTravel(rows, ids, travel)), { a: 7, b: 9 });
  assert.deepEqual(Object.fromEntries(drivesFromTravel(rows, ids, travel, new Set(['a', 'b']))), {
    a: 7,
  });
});
