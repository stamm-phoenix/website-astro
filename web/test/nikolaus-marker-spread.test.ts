import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spreadOffsets } from '../src/lib/nikolausMarkerSpread';

/** Pixels at zoom 18 (about 0.6 m per pixel at this latitude) between two drawn markers. */
function pixelsApart(
  a: { position: [number, number]; offset: [number, number] },
  b: { position: [number, number]; offset: [number, number] }
): number {
  const metersPerPixel = 0.6;
  const north = ((a.position[0] - b.position[0]) * 111_320) / metersPerPixel;
  const east =
    ((a.position[1] - b.position[1]) * 111_320 * Math.cos(47.9 * (Math.PI / 180))) / metersPerPixel;
  return Math.hypot(east + (a.offset[0] - b.offset[0]), -north + (a.offset[1] - b.offset[1]));
}

test('a visit alone stays where it is', () => {
  const spots = spreadOffsets([{ id: 'a', position: [47.9, 11.8] }]);
  assert.deepEqual(spots.get('a'), { position: [47.9, 11.8], offset: [0, 0] });
});

test('visits at one door get markers at least a tap apart', () => {
  const spots = spreadOffsets([
    { id: 'a', position: [47.9, 11.8] },
    { id: 'b', position: [47.9, 11.8] },
    { id: 'c', position: [47.90001, 11.8] },
    { id: 'far', position: [47.91, 11.8] },
  ]);
  assert.deepEqual(spots.get('far')?.offset, [0, 0]);
  const grouped = ['a', 'b', 'c'].map((id) => spots.get(id)!);
  for (let i = 0; i < grouped.length; i++) {
    for (let j = i + 1; j < grouped.length; j++) {
      assert.ok(pixelsApart(grouped[i], grouped[j]) >= 43);
    }
  }
});

test('two visits that would meet on one pixel after fanning out stay apart', () => {
  const spots = spreadOffsets([
    { id: 'a', position: [47.9, 11.8] },
    { id: 'b', position: [47.900158, 11.8] },
  ]);
  assert.ok(pixelsApart(spots.get('a')!, spots.get('b')!) >= 43);
});

test('the 25 m boundary is inclusive in both directions', () => {
  for (const distance of [25 - 1e-8, 25, 25 + 1e-8]) {
    const degrees = distance / 111_320;
    for (const position of [
      [degrees, 0],
      [0, -degrees],
    ] as const) {
      const spots = spreadOffsets([
        { id: 'a', position: [0, 0] },
        { id: 'b', position: [...position] },
      ]);
      assert.deepEqual(spots.get('a')?.offset, distance <= 25 ? [0, -22] : [0, 0]);
    }
  }
});

test('a visit joins the first matching group and can match any member', () => {
  const spots = spreadOffsets([
    { id: 'first', position: [0, 0] },
    { id: 'second', position: [0.0003, 0] },
    { id: 'bridge', position: [0.00015, 0] },
    { id: 'extension', position: [0.00027, 0] },
  ]);
  const centre = [(0.00015 + 0.00027) / 3, 0];
  assert.deepEqual(Array.from(spots), [
    ['first', { position: centre, offset: [0, -25] }],
    ['bridge', { position: centre, offset: [22, 13] }],
    ['extension', { position: centre, offset: [-22, 13] }],
    ['second', { position: [0.0003, 0], offset: [0, 0] }],
  ]);
});
