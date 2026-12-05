import assert from 'node:assert/strict';
import test from 'node:test';
import { drivesToNext } from '../lib/nikolaus-dispo-drives';

const route = {
  stops: [
    { id: 'a', driveMinutes: 8 },
    { id: 'b', driveMinutes: 11.6 },
    { id: 'c', driveMinutes: 5 },
  ],
};

test('each visit gets the drive to the next one, the last one none', () => {
  assert.deepEqual(
    drivesToNext(route, () => true),
    [12, 5, null]
  );
  assert.deepEqual(
    drivesToNext({ stops: [] }, () => true),
    []
  );
});

test('only real driving times are kept, estimates stay empty', () => {
  assert.deepEqual(
    drivesToNext(route, () => false),
    [null, null, null]
  );
  // E.g. the address of c was not found
  assert.deepEqual(
    drivesToNext(route, (from, to) => from !== 'c' && to !== 'c'),
    [12, null, null]
  );
});
