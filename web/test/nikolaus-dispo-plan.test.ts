import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  blockedHints,
  releaseBlockedPins,
  missingDrives,
  restoreDispoDraft,
  toProblem,
} from '../src/lib/nikolausDispoPlan';
import { blockedTeams } from '../src/lib/nikolausDispo';
import type { StaffNikolausBooking } from '../src/lib/types/nikolaus';
import type { StaffNikolausDispoData, StaffNikolausDispoRow } from '../src/lib/types/nikolausStaff';

const DATE = '2026-12-05';

function booking(id: string, time: string): StaffNikolausBooking {
  return {
    id,
    slotKey: `${DATE}T${time}`,
    childrenCount: 1,
    internalTags: [],
    familyName: id,
  } as unknown as StaffNikolausBooking;
}

function row(bookingId: string, order: number, extra: Partial<StaffNikolausDispoRow> = {}) {
  return {
    bookingId,
    team: 'A',
    order,
    slotKey: `${DATE}T17:00`,
    plannedArrival: '17:00',
    fixed: false,
    visited: false,
    visitedAt: '',
    ...extra,
  };
}

function data(
  rows: StaffNikolausDispoRow[],
  stops = [booking('1', '17:00'), booking('2', '17:00'), booking('3', '17:00')]
): StaffNikolausDispoData {
  return {
    date: DATE,
    teams: [{ name: 'A', color: '#000' }],
    minutesPerChild: 5,
    minVisitMinutes: 10,
    maxVisitMinutes: 45,
    stops,
    travel: [
      [0, 5, 5, 5],
      [5, 0, 5, 5],
      [5, 5, 0, 5],
      [5, 5, 5, 0],
    ],
    travelSource: 'route',
    rows,
    version: 'v',
    pendingCount: 0,
    members: {},
  };
}

describe('restoring a saved Dispo', () => {
  test('puts visits checked off out of order first without asking to save', () => {
    const restored = restoreDispoDraft(
      data([
        row('1', 1),
        row('2', 2),
        row('3', 3, {
          visited: true,
          visitedAt: '17:20',
          checkedOffAt: '2026-12-05T16:20:00.000Z',
        }),
      ])
    );
    assert.deepEqual(restored.assignment.A, ['3', '1', '2']);
    assert.deepEqual(restored.changes, []);
  });

  test('keeps a saved order that already starts with the checked-off visits', () => {
    const restored = restoreDispoDraft(
      data([
        row('1', 1, { visited: true, visitedAt: '17:10' }),
        row('2', 2, { plannedArrival: '17:15' }),
        row('3', 3, { plannedArrival: '17:30' }),
      ])
    );
    assert.deepEqual(restored.assignment.A, ['1', '2', '3']);
    assert.deepEqual(restored.changes, []);
  });

  test('calculates the times anew from a late check-off without asking to save', () => {
    const restored = restoreDispoDraft(
      data(
        [
          row('1', 1, { visited: true, visitedAt: '17:30' }),
          row('2', 2, { plannedArrival: '17:15' }),
        ],
        [booking('1', '17:00'), booking('2', '17:00')]
      )
    );
    assert.deepEqual(restored.assignment.A, ['1', '2']);
    assert.deepEqual(restored.changes, []);
  });
});

describe('tags of the families', () => {
  /** Team A has a Nikolaus who must not visit families tagged „Wölflinge Nord“. */
  function tagged(rows: StaffNikolausDispoRow[]): StaffNikolausDispoData {
    const family = { ...booking('2', '17:00'), internalTags: ['Wölflinge Nord'] };
    return {
      ...data(rows, [booking('1', '17:00'), family]),
      teams: [
        { name: 'A', color: '#000' },
        { name: 'B', color: '#fff' },
      ],
      travel: [
        [0, 5, 5],
        [5, 0, 5],
        [5, 5, 0],
      ],
      members: {
        A: [
          {
            personId: 'n',
            name: 'Nikolaus A',
            role: 'Nikolaus',
            negativeTags: ['wölflinge nord'],
            positiveTags: [],
          },
        ],
      },
    };
  }

  test('names a family saved with a team its tags rule out, without marking it unsaved', () => {
    const source = tagged([row('1', 1), row('2', 2)]);
    const restored = restoreDispoDraft(source);
    assert.deepEqual(restored.changes, []);
    const hints = blockedHints(source, toProblem(source), restored.assignment);
    assert.equal(hints.length, 1);
    assert.match(hints[0], /^Familie 2: passt wegen der Merkmale nicht zu Team A/);
  });

  test('leaves checked-off visits with their team', () => {
    const source = tagged([
      row('1', 1),
      row('2', 2, { fixed: true, visited: true, visitedAt: '17:20' }),
    ]);
    const problem = toProblem(source);
    assert.deepEqual(blockedHints(source, problem, { A: ['1', '2'], B: [] }), []);
    const released = releaseBlockedPins(source, problem, { '2': 'A' });
    assert.deepEqual(released, { fixed: { '2': 'A' }, hints: [] });
  });

  test('puts a new family only into a team its tags allow', () => {
    const restored = restoreDispoDraft(tagged([row('1', 1)]));
    assert.deepEqual(restored.assignment.B, ['2']);
  });

  test('lets go of a held team that the tags rule out', () => {
    const source = tagged([row('1', 1, { fixed: true }), row('2', 2, { fixed: true })]);
    const released = releaseBlockedPins(source, toProblem(source), { '1': 'A', '2': 'A' });
    assert.deepEqual(released.fixed, { '1': 'A' });
    assert.equal(released.hints.length, 1);
    assert.match(released.hints[0], /^Familie 2: war bei Team A festgehalten/);
  });
});

describe('a family that fits no team', () => {
  test('goes to the team with fewer conflicts and is named', () => {
    const member = (personId: string, role: string) => ({
      personId,
      name: personId,
      role,
      negativeTags: ['Wölflinge'],
      positiveTags: [],
    });
    const source: StaffNikolausDispoData = {
      ...data([], [{ ...booking('1', '17:00'), internalTags: ['Wölflinge'] }]),
      teams: [
        { name: 'A', color: '#000' },
        { name: 'B', color: '#fff' },
      ],
      travel: [
        [0, 5],
        [5, 0],
      ],
      members: { A: [member('n', 'Nikolaus'), member('e', 'Engerl')], B: [member('k', 'Krampus')] },
    };
    const problem = toProblem(source);
    assert.deepEqual(blockedTeams(problem, '1'), ['A']);
    assert.deepEqual(blockedHints(source, problem, { A: [], B: ['1'] }), [
      'Familie 1: passt wegen der Merkmale zu keinem Team und ist bei Team B. Ändere die Einteilung oder sprich mit dem Team.',
    ]);
  });
});

describe('drives of a saved Dispo', () => {
  test('are missing when a visit with a next one has none; the last one never needs one', () => {
    assert.equal(missingDrives([row('1', 1, { driveToNext: 5 }), row('2', 2)]), false);
    assert.equal(missingDrives([row('1', 1), row('2', 2, { driveToNext: 5 })]), true);
    assert.equal(missingDrives([row('1', 1), row('2', 1, { team: 'B' })]), false);
  });
});
