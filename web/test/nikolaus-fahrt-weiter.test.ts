import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fahrtWeiter } from '../src/lib/nikolausFahrtWeiter';
import type { StaffNikolausFahrtStop } from '../src/lib/types/nikolausStaff';

function stop(
  familyName: string,
  plannedArrival: string,
  extra: Partial<StaffNikolausFahrtStop> = {}
): StaffNikolausFahrtStop {
  return {
    familyName,
    plannedArrival,
    visited: false,
    driveToNextMinutes: 12,
    ...extra,
  } as StaffNikolausFahrtStop;
}

test('names the next family, the drive and when to be done', () => {
  const stops = [stop('Huber', '17:00'), stop('Maier', '17:40')];
  assert.deepEqual(fahrtWeiter(stops, 0, 'Pfarrheim', '17:10'), {
    family: 'Maier',
    base: 'Pfarrheim',
    driveMinutes: 12,
    estimated: false,
    doneBy: '17:28',
    late: false,
  });
  assert.equal(fahrtWeiter(stops, 0, 'Pfarrheim', '17:30')?.late, true);
  // Not on the visit day: never late
  assert.equal(fahrtWeiter(stops, 0, 'Pfarrheim', null)?.late, false);
});

test('after the last visit it is the way back to the base, without a time', () => {
  const stops = [stop('Huber', '17:00', { driveToNextMinutes: 9 })];
  assert.deepEqual(fahrtWeiter(stops, 0, 'Pfarrheim', '18:00'), {
    family: null,
    base: 'Pfarrheim',
    driveMinutes: 9,
    estimated: false,
    doneBy: null,
    late: false,
  });
});

test('nothing when the next visit of the route is already checked off or the drive is unknown', () => {
  const stops = [stop('Huber', '17:00'), stop('Maier', '17:40', { visited: true })];
  assert.equal(fahrtWeiter(stops, 0, 'Pfarrheim', null), null);
  const unknown = [stop('Huber', '17:00', { driveToNextMinutes: null }), stop('Maier', '17:40')];
  assert.deepEqual(fahrtWeiter(unknown, 0, 'Pfarrheim', null), {
    family: 'Maier',
    base: 'Pfarrheim',
    driveMinutes: null,
    estimated: false,
    doneBy: null,
    late: false,
  });
});

test('an estimated drive gives no time to be done by', () => {
  const stops = [stop('Huber', '17:00', { driveEstimated: true }), stop('Maier', '17:40')];
  const weiter = fahrtWeiter(stops, 0, 'Pfarrheim', '18:00');
  assert.equal(weiter?.estimated, true);
  assert.equal(weiter?.doneBy, null);
  assert.equal(weiter?.late, false);
});

test('a moved next visit gives no time to be done by', () => {
  const stops = [stop('Huber', '17:00'), stop('Maier', '17:30', { moved: true })];
  const weiter = fahrtWeiter(stops, 0, 'Pfarrheim', '17:25');
  assert.equal(weiter?.doneBy, null);
  assert.equal(weiter?.late, false);
  assert.equal(weiter?.driveMinutes, 12);
});
