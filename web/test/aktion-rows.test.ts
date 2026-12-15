import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAktionRows } from '../src/lib/aktionRows.ts';
import type { CampflowEvent } from '../src/lib/types/aktionen.ts';
import type { StaffAktion } from '../../api/lib/aktionen-model.ts';

function event(id: string, title: string, start: string, keineAktion = false): CampflowEvent {
  return {
    id,
    title,
    published: true,
    start_date: start,
    end_date: start,
    max_persons: null,
    archived: false,
    url: null,
    collection: null,
    zuschussfaehig: true,
    keineAktion,
  };
}

function entry(id: string, title: string, start: string, campflowId: string | null = null) {
  return {
    id,
    etag: '1',
    campflowId,
    title,
    stufen: [],
    start,
    end: '',
    link: '',
    description: '',
  } satisfies StaffAktion;
}

test('an entry that probably is an event stands once, as the guess of that event', () => {
  const rows = buildAktionRows(
    [event('evt_1', 'Elternabend Wölflinge', '2026-09-18')],
    [entry('e1', 'Elternabend', '2026-09-18')],
    true
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.event?.id, 'evt_1');
  assert.equal(rows[0]?.entry, null);
  assert.equal(rows[0]?.vermutet?.id, 'e1');
});

test('an entry belongs to the nearest of two similar events only', () => {
  const rows = buildAktionRows(
    [event('evt_a', 'Lager', '2026-09-20'), event('evt_b', 'Lager', '2026-09-18')],
    [entry('e1', 'Lager', '2026-09-18')],
    true
  );
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.event?.id === 'evt_b')?.vermutet?.id, 'e1');
  assert.equal(rows.find((r) => r.event?.id === 'evt_a')?.vermutet, null);
});

test('linked entries, unrelated entries and orders are not merged', () => {
  const rows = buildAktionRows(
    [
      event('evt_1', 'Sommerlager', '2026-08-01'),
      event('evt_2', 'Pulli-Bestellung', '2026-08-01', true),
    ],
    [
      entry('e1', 'Sommerlager', '2026-08-01', 'evt_1'),
      entry('e2', 'Pulli-Bestellung', '2026-08-01'),
    ],
    true
  );
  assert.deepEqual(
    rows.map((r) => [r.key, r.entry?.id ?? null, r.vermutet?.id ?? null]),
    [
      ['evt_1', 'e1', null],
      ['evt_2', null, null],
      ['sp-e2', 'e2', null],
    ]
  );
});

test('without CampFlow data nothing is merged and linked entries show on their own', () => {
  const rows = buildAktionRows([], [entry('e1', 'Sommerlager', '2026-08-01', 'evt_1')], false);
  assert.deepEqual(
    rows.map((r) => r.key),
    ['sp-e1']
  );
});
