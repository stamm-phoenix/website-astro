import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialNames, relabel, teamTitle } from '../src/lib/nikolausTeamName';
import { buildEinteilungBild } from '../src/lib/nikolausEinteilungBild';

test('a team shows its name next to the letter when it has one', () => {
  assert.equal(teamTitle('A', 'Rentiere'), 'Team A · Rentiere');
  assert.equal(teamTitle('B'), 'Team B');
  assert.equal(teamTitle('B', ''), 'Team B');
});

test('a rename gives every team the name of its day, and takes a removed one away', () => {
  const teams = [
    { name: 'A', color: '#1', label: 'Alt' },
    { name: 'B', color: '#2', label: 'Engel' },
  ];
  assert.deepEqual(relabel(teams, { A: 'Rentiere' }), [
    { name: 'A', color: '#1', label: 'Rentiere' },
    { name: 'B', color: '#2', label: undefined },
  ]);
});

test('only the teams the Steuerung offers keep their names', () => {
  assert.deepEqual(officialNames({ A: 'Rentiere', C: 'Engel' }, ['A', 'B']), { A: 'Rentiere' });
  assert.deepEqual(officialNames(undefined, ['A']), {});
});

test('the picture of the Einteilung names the teams', () => {
  const days = buildEinteilungBild(
    [{ date: '2026-12-05', teams: ['A', 'B'], familyTags: null }],
    [],
    () => '',
    () => '#000',
    (date) => date,
    (date, team) => (team === 'A' ? 'Rentiere' : undefined)
  );
  assert.deepEqual(
    days[0].teams.map((team) => [team.name, team.label]),
    [
      ['A', 'Rentiere'],
      ['B', undefined],
    ]
  );
});
