import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spreadOffsets } from '../src/lib/nikolausMarkerSpread';

test('a visit alone stays where it is', () => {
  const offsets = spreadOffsets([{ id: 'a', position: [47.9, 11.8] }]);
  assert.deepEqual(offsets.get('a'), [0, 0]);
});

test('visits at one door get different offsets at least a tap apart', () => {
  const offsets = spreadOffsets([
    { id: 'a', position: [47.9, 11.8] },
    { id: 'b', position: [47.9, 11.8] },
    { id: 'c', position: [47.90001, 11.8] },
    { id: 'far', position: [47.91, 11.8] },
  ]);
  assert.deepEqual(offsets.get('far'), [0, 0]);
  const grouped = ['a', 'b', 'c'].map((id) => offsets.get(id)!);
  for (let i = 0; i < grouped.length; i++) {
    for (let j = i + 1; j < grouped.length; j++) {
      const distance = Math.hypot(grouped[i][0] - grouped[j][0], grouped[i][1] - grouped[j][1]);
      assert.ok(distance >= 43);
    }
  }
});
