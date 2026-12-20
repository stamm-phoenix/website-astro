import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autosText } from '../src/lib/fahrtenStatus';
import type { CampflowEventDetail } from '../src/lib/types/aktionen';

function detail(seats: [hin: unknown, rueck: unknown][]): CampflowEventDetail {
  return {
    columns: [
      { id: 'c1', name: 'Plätze Hinfahrt' },
      { id: 'c2', name: 'Plätze Rückfahrt' },
    ],
    persons: seats.map(([hin, rueck], i) => ({
      id: `p${i}`,
      name: { first_name: `Person${i}`, last_name: 'Test' },
      c1: hin,
      c2: rueck,
    })),
  } as unknown as CampflowEventDetail;
}

test('not loaded yet shows nothing', () => {
  assert.equal(autosText(null), null);
});

test('no offered seats means no cars', () => {
  assert.equal(
    autosText(
      detail([
        [0, 0],
        ['', ''],
      ])
    ),
    'Noch keine Autos'
  );
});

test('equal numbers of cars in both directions are named once', () => {
  assert.equal(autosText(detail([[4, 4]])), '1 Auto geplant');
  assert.equal(
    autosText(
      detail([
        [2, 2],
        [2, 2],
        [0, 0],
      ])
    ),
    '2 Autos geplant'
  );
});

test('different numbers name both directions', () => {
  assert.equal(autosText(detail([[4, 0]])), 'Hin 1 Auto, zurück 0 Autos');
});
