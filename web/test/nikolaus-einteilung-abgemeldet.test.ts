import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  abgemeldeteKuechenPosten,
  abgemeldeteTeamPosten,
  gueltigePosten,
} from '../src/lib/nikolausEinteilungAbgemeldet';
import { readyTeams } from '../src/lib/nikolausEinteilung';
import { exportQuestion } from '../src/lib/nikolausEinteilungExport';
import type { EinteilungAssignment, EinteilungPerson } from '../src/lib/nikolausEinteilung';

const DAY = '2026-12-05';
const OTHER = '2026-12-06';

function person(id: string, availability: EinteilungPerson['availability']): EinteilungPerson {
  return { id, name: id, availability, positiveTags: [], negativeTags: [] };
}

const persons = new Map(
  [
    // Was Nikolaus, now only the kitchen that day
    person('anna', { [DAY]: ['Küche'] }),
    // Cannot come on DAY at all any more
    person('ben', { [OTHER]: ['Fahrer*in'] }),
    person('cem', { [DAY]: ['Fahrer*in', 'Küche'] }),
  ].map((p) => [p.id, p])
);

function post(
  personId: string,
  team: string,
  role: EinteilungAssignment['role'],
  fixed = false
): EinteilungAssignment {
  return { personId, date: DAY, team, role, fixed };
}

describe('abgemeldeteTeamPosten', () => {
  test('finds team posts whose tick was taken away, and whole days', () => {
    const assignments = [
      post('anna', 'A', 'Nikolaus', true),
      post('ben', 'A', 'Krampus'),
      post('cem', 'A', 'Fahrer*in'),
    ];
    assert.deepEqual(
      abgemeldeteTeamPosten(assignments, persons).map((p) => [p.personId, p.wholeDay, p.fixed]),
      [
        ['anna', false, true],
        ['ben', true, false],
      ]
    );
  });

  test('leaves out persons that are not known any more', () => {
    assert.deepEqual(abgemeldeteTeamPosten([post('dora', 'A', 'Nikolaus')], persons), []);
  });

  test('a withdrawn Nikolaus keeps the team from setting off', () => {
    const assignments = [post('anna', 'A', 'Nikolaus'), post('cem', 'A', 'Fahrer*in')];
    const days = [{ date: DAY, teams: ['A'], familyTags: null }];
    assert.equal(readyTeams(days, assignments).size, 1);
    assert.equal(readyTeams(days, gueltigePosten(assignments, persons)).size, 0);
  });
});

describe('abgemeldeteKuechenPosten', () => {
  test('finds saved kitchen posts of shown days whose tick was taken away', () => {
    const rows = [
      post('anna', 'Küche', 'Küche'),
      post('ben', 'Küche', 'Küche'),
      post('cem', 'Küche', 'Küche'),
      { ...post('ben', 'Küche', 'Küche'), date: '2025-12-05' },
    ];
    assert.deepEqual(
      abgemeldeteKuechenPosten(rows, persons, [DAY, OTHER]).map((p) => [p.personId, p.wholeDay]),
      [['ben', true]]
    );
  });
});

describe('exportQuestion', () => {
  test('asks only for a draft or for persons without a tick', () => {
    assert.equal(exportQuestion('pdf', false, 0), null);
    assert.equal(exportQuestion('bild', false, 1)?.title, 'Trotzdem exportieren?');
    assert.match(exportQuestion('bild', false, 2)?.message ?? '', /^2 Personen sind eingeteilt/);
    const both = exportQuestion('pdf', true, 1);
    assert.equal(both?.title, 'Ungespeicherten Stand exportieren?');
    assert.match(both?.message ?? '', /Das PDF zeigt den Entwurf.*Eine Person ist eingeteilt/);
  });
});
