import assert from 'node:assert/strict';
import test from 'node:test';
import { drivesToNext } from '../lib/nikolaus-dispo-drives';

test('each visit gets the drive to the next one, the last one none', () => {
  const route = { stops: [{ driveMinutes: 8 }, { driveMinutes: 11.6 }, { driveMinutes: 5 }] };
  assert.deepEqual(drivesToNext(route), [12, 5, null]);
  assert.deepEqual(drivesToNext({ stops: [] }), []);
});
