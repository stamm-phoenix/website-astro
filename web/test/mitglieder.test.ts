import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  gruppen,
  mitgliederNachAnsicht,
  mitgliedSeit,
  mitgliedStatus,
  sortMitglieder,
  type MitgliederAnsicht,
} from '../src/lib/mitglieder';
import type { CampflowPerson } from '../../api/lib/campflow';

const TODAY = '2026-10-23';

function person(id: string, groups: string[], extra: Partial<CampflowPerson> = {}): CampflowPerson {
  return {
    id,
    name: { first_name: id, last_name: 'Muster' },
    group_names: groups,
    join_date: '2020-09-01',
    leave_date: null,
    ...extra,
  };
}

test('the status follows the join and leave date', () => {
  assert.equal(mitgliedStatus(person('a', []), TODAY), 'aktiv');
  assert.equal(mitgliedStatus(person('a', [], { leave_date: TODAY }), TODAY), 'ausgetreten');
  assert.equal(mitgliedStatus(person('a', [], { leave_date: '2026-12-31' }), TODAY), 'aktiv');
  assert.equal(mitgliedStatus(person('a', [], { join_date: '2026-11-01' }), TODAY), 'kuenftig');

  assert.equal(mitgliedSeit(person('a', []), TODAY), 'Mitglied seit 01.09.2020');
  assert.equal(
    mitgliedSeit(person('a', [], { leave_date: '2026-12-31' }), TODAY),
    'Mitglied seit 01.09.2020, tritt am 31.12.2026 aus'
  );
  assert.equal(
    mitgliedSeit(person('a', [], { leave_date: '2026-01-31' }), TODAY),
    'Ausgetreten am 31.01.2026'
  );
  assert.equal(
    mitgliedSeit(person('a', [], { join_date: '2026-11-01' }), TODAY),
    'Tritt am 01.11.2026 ein'
  );
});

test('the Stufen come first in their order, then the other groups by name', () => {
  const persons = [
    person('a', ['🔴 Rover', '🐦‍🔥 Leiter*in']),
    person('b', ['🟠 Wölfling', ' 🟠 Wölfling ']),
    person('c', ['⚜️ Ehemalige*r', '🟢 Pfadfinder*in']),
    person('d', ['🔵 Jungpfadfinder*in']),
  ];
  assert.deepEqual(gruppen(persons), [
    '🟠 Wölfling',
    '🔵 Jungpfadfinder*in',
    '🟢 Pfadfinder*in',
    '🔴 Rover',
    '⚜️ Ehemalige*r',
    '🐦‍🔥 Leiter*in',
  ]);
});

test('groups and „Alle“ show current members, former ones have a tab of their own', () => {
  const rover = person('rover', ['🔴 Rover']);
  const ohne = person('ohne', []);
  const neu = person('neu', ['🔴 Rover'], { join_date: '2026-11-01' });
  const weg = person('weg', ['🔴 Rover'], { leave_date: '2025-08-31' });
  const all = [rover, ohne, neu, weg];
  const results = mitgliederNachAnsicht(all, '', TODAY);
  const ids = (ansicht: MitgliederAnsicht) => results.get(ansicht)?.map((p) => p.id);

  assert.deepEqual(ids('alle'), ['rover', 'ohne', 'neu']);
  assert.deepEqual(ids('gruppe:🔴 Rover'), ['rover', 'neu']);
  assert.deepEqual(ids('ohne-gruppe'), ['ohne']);
  assert.deepEqual(ids('ausgetreten'), ['weg']);
});

test('the search finds names, member numbers and addresses without accents', () => {
  const jose = person('José', [], {
    name: { first_name: 'José', last_name: 'Müller' },
    membership_number: 'M123',
    primary_email: 'jose@example.org',
    cc_emails: ['eltern.mueller@example.net', 42],
  });
  const found = (search: string) => mitgliederNachAnsicht([jose], search, TODAY).has('alle');
  assert.ok(found(''));
  assert.ok(found('jose mül'));
  assert.ok(found('m123'));
  assert.ok(found('example.org'));
  assert.ok(found('eltern.mueller'));
  assert.ok(!found('jose huber'));
});

test('members are sorted by last name, then first name', () => {
  const sorted = sortMitglieder([
    person('x', [], { name: { first_name: 'Zoe', last_name: 'Aigner' } }),
    person('y', [], { name: { first_name: 'Anna', last_name: 'Öller' } }),
    person('z', [], { name: { first_name: 'Anna', last_name: 'Aigner' } }),
  ]);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['z', 'x', 'y']
  );
});

test('tab results evaluate a search once per person, including members in multiple groups', () => {
  let nameReads = 0;
  const rover = {
    ...person('José', ['🔴 Rover', ' 🔴 Rover ', 'Vorstand']),
    get name() {
      nameReads += 1;
      return { first_name: 'José', last_name: 'Muster' };
    },
  };
  const ohne = person('ohne', ['  ']);
  const weg = person('weg', ['Ehemalige'], { leave_date: TODAY });
  const persons = [rover, ohne, weg];
  const result = mitgliederNachAnsicht(persons, ' JOSE  muster ', TODAY);

  assert.equal(nameReads, 1);
  assert.deepEqual(result.get('alle'), [rover]);
  assert.deepEqual(result.get('gruppe:🔴 Rover'), [rover]);
  assert.deepEqual(result.get('gruppe:Vorstand'), [rover]);
  assert.equal(result.get('ohne-gruppe')?.length ?? 0, 0);
  assert.equal(result.get('ausgetreten')?.length ?? 0, 0);
  assert.ok(gruppen(persons).includes('Ehemalige'));
});

test('tab results reflect changes to the date, search and loaded members', () => {
  const neu = person('neu', ['🔴 Rover'], { join_date: '2026-11-01' });
  const ohne = person('ohne', []);
  const weg = person('weg', ['🔴 Rover'], { leave_date: TODAY });
  const persons = [neu, ohne, weg];
  const ids = (result: ReturnType<typeof mitgliederNachAnsicht>, view: MitgliederAnsicht) =>
    (result.get(view) ?? []).map((p) => p.id);

  const before = mitgliederNachAnsicht(persons, '', '2026-10-22');
  assert.deepEqual(ids(before, 'alle'), ['neu', 'ohne', 'weg']);
  assert.deepEqual(ids(before, 'gruppe:🔴 Rover'), ['neu', 'weg']);
  assert.deepEqual(ids(before, 'ausgetreten'), []);

  const today = mitgliederNachAnsicht(persons, '   ', TODAY);
  assert.deepEqual(ids(today, 'alle'), ['neu', 'ohne']);
  assert.deepEqual(ids(today, 'gruppe:🔴 Rover'), ['neu']);
  assert.deepEqual(ids(today, 'ohne-gruppe'), ['ohne']);
  assert.deepEqual(ids(today, 'ausgetreten'), ['weg']);

  const searched = mitgliederNachAnsicht(persons, 'weg', TODAY);
  assert.deepEqual(ids(searched, 'alle'), []);
  assert.deepEqual(ids(searched, 'ausgetreten'), ['weg']);

  const reloaded = mitgliederNachAnsicht([{ ...weg, leave_date: null }], 'weg', TODAY);
  assert.deepEqual(ids(reloaded, 'gruppe:🔴 Rover'), ['weg']);
  assert.deepEqual(ids(reloaded, 'ausgetreten'), []);
});
