import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tagsOfEveryTeam, teamTags } from '../src/lib/nikolausTeamMerkmale';
import type { EinteilungAssignment, HelperRole } from '../src/lib/nikolausEinteilung';

const DATE = '2026-12-05';

const persons = new Map([
  ['n1', { negativeTags: ['Wölflinge', 'Jupfis'] }],
  ['e1', { negativeTags: ['wölflinge'] }],
  ['f1', { negativeTags: ['Rover'] }],
  ['n2', { negativeTags: ['Wölflinge '] }],
  ['k2', { negativeTags: ['Pfadis'] }],
]);

function post(personId: string, team: string, role: HelperRole, date = DATE): EinteilungAssignment {
  return { personId, date, team, role, fixed: false };
}

const assignments = [
  post('n1', 'A', 'Nikolaus'),
  post('e1', 'A', 'Engerl'),
  post('f1', 'A', 'Fahrer*in'),
  post('n2', 'B', 'Nikolaus'),
  post('k2', 'B', 'Krampus'),
  post('f1', 'B', 'Nikolaus', '2026-12-06'),
];

describe('Merkmale of the teams in the Einteilung', () => {
  test('lists each tag once and leaves out the Fahrer*in and other days', () => {
    assert.deepEqual(teamTags(assignments, persons, DATE, 'A'), ['Wölflinge', 'Jupfis']);
    assert.deepEqual(teamTags(assignments, persons, DATE, 'B'), ['Wölflinge ', 'Pfadis']);
    assert.deepEqual(teamTags(assignments, persons, DATE, 'C'), []);
  });

  test('warns about a tag that every team of the day has', () => {
    assert.deepEqual(tagsOfEveryTeam(assignments, persons, DATE, ['A', 'B']), ['Wölflinge']);
    assert.deepEqual(tagsOfEveryTeam(assignments, persons, DATE, ['A', 'B', 'C']), []);
    assert.deepEqual(tagsOfEveryTeam(assignments, persons, DATE, ['A']), []);
  });
});
