import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDispo, solveDispo } from '../lib/nikolaus-dispo';
import type { DispoProblem, DispoStop } from '../lib/nikolaus-dispo';

function stop(id: string, slotStart: number): DispoStop {
  return { id, slotStart, slotEnd: slotStart + 30, duration: 20 };
}

/** Minutes a team drives and visits. */
function work(problem: DispoProblem, assignment: Record<string, string[]>, team: string): number {
  const route = evaluateDispo(problem, assignment).routes.find((r) => r.team === team);
  return (
    (route?.driveMinutes ?? 0) + (route?.stops ?? []).reduce((sum, s) => sum + s.end - s.start, 0)
  );
}

test('visits that cost the same driving in every team are spread evenly', () => {
  // Six families in one street, two of them at 17:00: one team could do five of them in a row
  const ids = ['1', '2', '3', '4', '5', '6'];
  const problem: DispoProblem = {
    stops: [
      stop('1', 1020),
      stop('2', 1020),
      stop('3', 1050),
      stop('4', 1080),
      stop('5', 1110),
      stop('6', 1140),
    ],
    teams: ['A', 'B'],
    travel: [
      [0, ...ids.map(() => 5)],
      ...ids.map((_, i) => [5, ...ids.map((__, j) => (i === j ? 0 : 1))]),
    ],
  };
  const result = solveDispo(problem);
  assert.equal(result.A.length, 3);
  assert.equal(result.B.length, 3);
  assert.equal(work(problem, result, 'A'), work(problem, result, 'B'));
});

// Guards the weight: it passes without the workload too, but fails from about four times the
// current weight (0.02)
test('the workload does not send a team across the area for a small gain', () => {
  // Visit 1 is far from all others: the team going there drives home instead of across
  const problem: DispoProblem = {
    stops: [stop('1', 1020), stop('2', 1020), stop('3', 1050), stop('4', 1080), stop('5', 1110)],
    teams: ['A', 'B'],
    travel: [
      [0, 10, 10, 10, 10, 10],
      [10, 0, 15, 15, 15, 15],
      [10, 15, 0, 1, 1, 1],
      [10, 15, 1, 0, 1, 1],
      [10, 15, 1, 1, 0, 1],
      [10, 15, 1, 1, 1, 0],
    ],
  };
  const result = solveDispo(problem);
  const far = Object.values(result).find((ids) => ids.includes('1'));
  assert.deepEqual(far, ['1']);
});

test('checked-off visits count as work of their team', () => {
  // Team A has already done three long visits; the open one at 18:30 is a bit closer for A
  const problem: DispoProblem = {
    stops: [
      { ...stop('1', 1020), duration: 40 },
      { ...stop('2', 1065), duration: 40 },
      { ...stop('3', 1110), duration: 40 },
      stop('4', 1155),
    ],
    teams: ['A', 'B'],
    travel: [
      [0, 5, 5, 5, 4],
      [5, 0, 1, 1, 2],
      [5, 1, 0, 1, 2],
      [5, 1, 1, 0, 1],
      [4, 2, 2, 1, 0],
    ],
    done: {
      '1': { team: 'A', leftAt: 1060 },
      '2': { team: 'A', leftAt: 1105 },
      '3': { team: 'A', leftAt: 1150 },
    },
  };
  const result = solveDispo(problem);
  assert.deepEqual(result.A, ['1', '2', '3']);
  assert.deepEqual(result.B, ['4']);
});
