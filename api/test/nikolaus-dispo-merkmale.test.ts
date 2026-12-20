import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedTeams } from '../lib/nikolaus-dispo-teams';
import { solveDispo } from '../lib/nikolaus-dispo';
import type { DispoProblem } from '../lib/nikolaus-dispo';

/** Two visits next to each other at the same time, far from a third one later. */
function dispo(extra: Partial<DispoProblem> = {}): DispoProblem {
  return {
    stops: [
      { id: '1', slotStart: 1020, slotEnd: 1050, duration: 10 },
      { id: '2', slotStart: 1050, slotEnd: 1080, duration: 10 },
      { id: '3', slotStart: 1020, slotEnd: 1050, duration: 10 },
    ],
    teams: ['A', 'B'],
    travel: [
      [0, 5, 5, 30],
      [5, 0, 2, 30],
      [5, 2, 0, 30],
      [30, 30, 30, 0],
    ],
    ...extra,
  };
}

test('a blocked team never gets the visit, even when it would be the cheapest', () => {
  // Without the tag, visits 1 and 2 share a team: they are next to each other
  const free = solveDispo(dispo());
  const together = Object.values(free).find((ids) => ids.includes('1'));
  assert.ok(together?.includes('2'));

  for (const team of ['A', 'B']) {
    const result = solveDispo(dispo({ forbidden: { '2': [team] } }));
    assert.ok(!result[team].includes('2'), `Team ${team} must not get visit 2`);
    assert.deepEqual(Object.values(result).flat().sort(), ['1', '2', '3']);
  }
});

test('a tag beats a team held by hand', () => {
  const result = solveDispo(dispo({ fixed: { '2': 'A' }, forbidden: { '2': ['A'] } }));
  assert.ok(result.B.includes('2'));
});

test('a held team that the tags allow is kept', () => {
  const result = solveDispo(dispo({ fixed: { '2': 'A' }, forbidden: { '2': ['B'] } }));
  assert.ok(result.A.includes('2'));
});

test('blocked teams leave at least one team for every visit', () => {
  const problem = dispo({ forbidden: { '1': ['B'], '2': ['A', 'B'], '3': ['C'] } });
  assert.deepEqual(blockedTeams(problem, '1'), ['B']);
  assert.deepEqual(blockedTeams(problem, '2'), []);
  assert.deepEqual(blockedTeams(problem, '3'), []);
  const result = solveDispo(problem);
  assert.deepEqual(Object.values(result).flat().sort(), ['1', '2', '3']);
  assert.ok(result.A.includes('1'));
});

test('when every team is ruled out, the team with the fewest conflicts takes the visit', () => {
  for (const [team, other] of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const problem = dispo({
      forbidden: { '2': ['A', 'B'] },
      conflicts: { '2': { [team]: 1, [other]: 2 } },
    });
    assert.deepEqual(blockedTeams(problem, '2'), [other]);
    assert.ok(solveDispo(problem)[team].includes('2'));
  }
});
