import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedLockedDay, postsToSave } from '../src/lib/nikolausEinteilungSperre';

const LOCKED = new Set(['2026-12-05']);

function post(personId: string, date: string, team = 'A', fixed = false) {
  return { personId, date, team, role: 'Nikolaus' as const, fixed };
}

test('a change of an open day leaves the locked days alone', () => {
  const before = [post('1', '2026-12-05'), post('2', '2026-12-06')];
  const after = [post('1', '2026-12-05'), post('2', '2026-12-06', 'B')];
  assert.equal(changedLockedDay(before, after, LOCKED), null);
});

test('moving, adding or pinning a post of a locked day names that day', () => {
  const before = [post('1', '2026-12-05')];
  assert.equal(changedLockedDay(before, [post('1', '2026-12-05', 'B')], LOCKED), '2026-12-05');
  assert.equal(
    changedLockedDay(before, [...before, post('2', '2026-12-05')], LOCKED),
    '2026-12-05'
  );
  assert.equal(
    changedLockedDay(before, [post('1', '2026-12-05', 'A', true)], LOCKED),
    '2026-12-05'
  );
});

test('the locked days are saved as they are, the open days as derived', () => {
  const derived = [post('1', '2026-12-05', 'B'), post('2', '2026-12-06', 'B')];
  const saved = [
    post('1', '2026-12-05'),
    post('3', '2026-12-05', 'Küche'),
    post('2', '2026-12-06'),
  ];
  assert.deepEqual(postsToSave(derived, saved, LOCKED), [
    post('2', '2026-12-06', 'B'),
    post('1', '2026-12-05'),
    post('3', '2026-12-05', 'Küche'),
  ]);
});
