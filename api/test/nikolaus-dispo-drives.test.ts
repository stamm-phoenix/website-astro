import assert from 'node:assert/strict';
import test from 'node:test';
import { drivesToNext } from '../lib/nikolaus-dispo-drives';

test('each visit gets the drive to the next one, the last one the drive back to the base', () => {
  const route = {
    stops: [
      { driveMinutes: 8, end: 1030 },
      { driveMinutes: 11.6, end: 1060 },
      { driveMinutes: 5, end: 1090 },
    ],
    returnTime: 1099.4,
  };
  assert.deepEqual(drivesToNext(route), [12, 5, 9]);
});

test('without a return time the last drive stays unknown', () => {
  assert.deepEqual(drivesToNext({ stops: [{ driveMinutes: 3, end: 1030 }], returnTime: null }), [
    null,
  ]);
  assert.deepEqual(drivesToNext({ stops: [], returnTime: null }), []);
});
