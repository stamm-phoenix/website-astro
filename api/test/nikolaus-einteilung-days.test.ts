import assert from 'node:assert/strict';
import test from 'node:test';
import { solveEinteilung } from '../lib/nikolaus-einteilung';
import type { EinteilungProblem } from '../lib/nikolaus-einteilung';

test('a driver fixed to the later team makes that team ready on the open day', () => {
  const locked = '2026-12-05';
  const open = '2026-12-06';
  const problem: EinteilungProblem = {
    persons: [
      {
        id: 'n',
        name: 'Nikolaus',
        availability: { [locked]: ['Nikolaus'], [open]: ['Nikolaus'] },
        positiveTags: ['Bekannt'],
        negativeTags: [],
      },
      {
        id: 'f',
        name: 'Fahrer',
        availability: { [locked]: ['Fahrer*in'], [open]: ['Fahrer*in'] },
        positiveTags: [],
        negativeTags: [],
      },
    ],
    days: [
      { date: locked, teams: ['A'], familyTags: null },
      { date: open, teams: ['A', 'B'], familyTags: { A: [['Bekannt']], B: [] } },
    ],
    plannedDates: [open],
    fixed: [
      { personId: 'n', date: locked, team: 'A', role: 'Nikolaus', fixed: true },
      { personId: 'f', date: open, team: 'B', role: 'Fahrer*in', fixed: true },
      { personId: 'f', date: open, team: 'A', role: 'Fahrer*in', fixed: true },
    ],
  };

  assert.deepEqual(solveEinteilung(problem).assignments, [
    { personId: 'n', date: locked, team: 'A', role: 'Nikolaus', fixed: true },
    { personId: 'f', date: open, team: 'B', role: 'Fahrer*in', fixed: true },
    { personId: 'n', date: open, team: 'B', role: 'Nikolaus', fixed: false },
  ]);
});
