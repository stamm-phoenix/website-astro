import assert from 'node:assert/strict';
import test from 'node:test';
import {
  eventGroupNames,
  groupDisplayName,
  mapGroupToStufe,
  plainGroupName,
  stufenFromGroups,
} from '../lib/campflow-groups';

test('group names lose their emoji but keep the gender star and other symbols', () => {
  assert.equal(plainGroupName('🐦‍🔥 Leiter*in'), 'Leiter*in');
  assert.equal(plainGroupName('Gruppe 🟠  Wölfling 🏕️'), 'Gruppe Wölfling');
  assert.equal(plainGroupName('Eltern & Freunde (2026)'), 'Eltern & Freunde (2026)');
  assert.equal(plainGroupName('Leiter*in'), 'Leiter*in');
});

test('a group that is a Stufe is shown under the name of the Stufe', () => {
  assert.equal(groupDisplayName('🟠 Wölfling'), 'Wölflinge');
  assert.equal(groupDisplayName('Jungpfadfinder*in'), 'Jungpfadfinder');
  assert.equal(groupDisplayName('🟢 Pfadfinder*innen'), 'Pfadfinder');
  assert.equal(groupDisplayName('Rover'), 'Rover');
  // Only whole names count: a group that merely starts like a Stufe keeps its name
  assert.equal(groupDisplayName('Pfadfinder-Leiter*in'), 'Pfadfinder-Leiter*in');
  assert.equal(groupDisplayName('🐦‍🔥 Leiter*in'), 'Leiter*in');
});

test('CampFlow group names map to Stufen regardless of emoji, gender star and case', () => {
  assert.equal(mapGroupToStufe('🟠 Wölfling'), 'Wölflinge');
  assert.equal(mapGroupToStufe('  WÖS  '), 'Wölflinge');
  assert.equal(mapGroupToStufe('🔵 Jupfis'), 'Jungpfadfinder');
  assert.equal(mapGroupToStufe('Pfadfinder*innen'), 'Pfadfinder');
  assert.equal(mapGroupToStufe('🔴 Rover'), 'Rover');
  assert.equal(mapGroupToStufe('Leiter*innen'), undefined);
});

test('Stufen of several groups are unique and in their usual order', () => {
  assert.deepEqual(stufenFromGroups(['Rover', 'Wölflinge', 'wölfling', 42, 'Küche']), [
    'Wölflinge',
    'Rover',
  ]);
  assert.deepEqual(stufenFromGroups([]), []);
});

test('group names of an event are read from names and objects', () => {
  assert.deepEqual(
    eventGroupNames({
      groups: [{ id: 'g1', name: '🟢 Pfadis' }, { id: 'g2' }],
      group_names: ['Rover', 3],
      title: 'Sola',
    }),
    ['🟢 Pfadis', 'Rover']
  );
  assert.deepEqual(eventGroupNames({ groups: 'nope' }), []);
});
