import assert from 'node:assert/strict';
import test from 'node:test';
import {
  erwaehnungAufloesen,
  erwaehnungEindeutig,
  offeneErwaehnungen,
} from '../src/lib/protokollErwaehnung.ts';
import type { PersonOption } from '../../api/lib/protokoll-editor-model.ts';

const PERSONEN: PersonOption[] = [
  { login: 'lea@stamm-phoenix.de', name: 'Lea Leiterin', gruppe: 'leitende' },
  { login: 'leander@stamm-phoenix.de', name: 'Leander Alt', gruppe: 'leitende' },
  { login: 'max@stamm-phoenix.de', name: 'Max Muster', gruppe: 'leitende' },
];

test('a name that fits one person is resolved, several or none are not', () => {
  assert.equal(erwaehnungEindeutig(PERSONEN, 'Max')?.login, 'max@stamm-phoenix.de');
  assert.equal(erwaehnungEindeutig(PERSONEN, 'Lea Lei')?.login, 'lea@stamm-phoenix.de');
  assert.equal(erwaehnungEindeutig(PERSONEN, 'Lea'), null);
  assert.equal(erwaehnungEindeutig(PERSONEN, 'Zoe'), null);
  assert.equal(erwaehnungEindeutig(PERSONEN, 'M'), null);
});

test('only a space after the name resolves it, with the start of the @', () => {
  const treffer = erwaehnungAufloesen('Danke @Max ', PERSONEN);
  assert.equal(treffer?.person.login, 'max@stamm-phoenix.de');
  assert.equal(treffer?.start, 6);
  assert.equal(erwaehnungAufloesen('Danke @Max', PERSONEN), null);
  assert.equal(erwaehnungAufloesen('Danke @Lea ', PERSONEN), null);
});

test('plain @names are listed unless they are still being typed or are a link', () => {
  assert.deepEqual(offeneErwaehnungen('@Lea soll das machen'), ['Lea']);
  assert.deepEqual(offeneErwaehnungen('Danke @Max'), []);
  assert.deepEqual(offeneErwaehnungen('[@Max](person:max@stamm-phoenix.de) macht das'), []);
  assert.deepEqual(offeneErwaehnungen('Mail an lea@stamm-phoenix.de bitte'), []);
});
