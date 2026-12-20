import assert from 'node:assert/strict';
import test from 'node:test';
import {
  averageMembers,
  monthlyStats,
  nothingRecorded,
  shownStatus,
} from '../src/lib/anwesenheit.ts';
import type { AnwesenheitMeeting } from '../../api/lib/anwesenheit-model.ts';

function meeting(date: string, members: number, cancelled = false): AnwesenheitMeeting {
  return { stufe: 'Wölflinge', date, members, excused: 1, guests: 0, notes: '', cancelled };
}

test('a cancelled Gruppenstunde does not lower the average of its month', () => {
  const [october] = monthlyStats(
    [
      meeting('2026-10-02', 6),
      meeting('2026-10-09', 0, true),
      meeting('2026-10-16', 8),
      { ...meeting('2026-10-16', 3), stufe: 'Rover' },
    ],
    'Wölflinge'
  );

  assert.deepEqual(october, {
    month: '2026-10',
    termine: 2,
    cancelled: 1,
    members: 14,
    excused: 2,
    guests: 0,
  });
  assert.equal(averageMembers(october), 7);
});

test('a month with only cancelled Gruppenstunden has an average of 0', () => {
  const [month] = monthlyStats([meeting('2026-08-07', 0, true)], 'Wölflinge');

  assert.equal(month.termine, 0);
  assert.equal(averageMembers(month), 0);
});

const child = (id: string, status: 'anwesend' | 'entschuldigt' | 'abwesend') => ({ id, status });
const termin = (overrides: Partial<Parameters<typeof nothingRecorded>[0]> = {}) => ({
  editable: true,
  cancelled: false,
  markedAbsent: false,
  children: [child('per_1', 'abwesend'), child('per_2', 'abwesend')] as never,
  guests: [],
  anonymized: 0,
  anonymizedExcused: 0,
  anonymizedGuests: 0,
  ...overrides,
});

test('a Termin without any entry counts as not recorded yet', () => {
  assert.equal(nothingRecorded(termin()), true);
});

test('a child, a guest or a cancellation means something is recorded', () => {
  assert.equal(
    nothingRecorded(
      termin({ children: [child('per_1', 'anwesend'), child('per_2', 'abwesend')] as never })
    ),
    false
  );
  assert.equal(
    nothingRecorded(termin({ children: [child('per_1', 'entschuldigt')] as never })),
    false
  );
  assert.equal(nothingRecorded(termin({ guests: [{ id: '1', name: 'Gast' }] })), false);
  assert.equal(nothingRecorded(termin({ cancelled: true })), false);
  assert.equal(nothingRecorded(termin({ markedAbsent: true })), false);
  assert.equal(nothingRecorded(termin({ anonymized: 2 })), false);
});

test('an old Termin that cannot be edited is never shown as not recorded', () => {
  assert.equal(nothingRecorded(termin({ editable: false })), false);
});

test('a child nobody tapped shows no choice while nothing is recorded', () => {
  assert.equal(shownStatus(child('per_1', 'abwesend'), true, []), 'offen');
  assert.equal(shownStatus(child('per_1', 'abwesend'), true, ['per_1']), 'abwesend');
  assert.equal(shownStatus(child('per_1', 'abwesend'), false, []), 'abwesend');
  assert.equal(shownStatus(child('per_1', 'anwesend'), false, []), 'anwesend');
});
