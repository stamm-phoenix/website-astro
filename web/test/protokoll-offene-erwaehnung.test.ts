import assert from 'node:assert/strict';
import test from 'node:test';
import { offeneErwaehnungen } from '../src/lib/protokollErwaehnung.ts';

test('plain @names are listed, links, addresses and code are not', () => {
  assert.deepEqual(offeneErwaehnungen('@Lea soll das machen'), ['Lea']);
  assert.deepEqual(offeneErwaehnungen('[@Max](person:max@stamm-phoenix.de) macht das'), []);
  assert.deepEqual(offeneErwaehnungen('Mail an lea@stamm-phoenix.de bitte'), []);
  assert.deepEqual(offeneErwaehnungen('Befehl `@Nora` und\n```\n@Max\n```\nDanke @Lea!'), ['Lea']);
});

test('a name at the end is only skipped in the item being typed in', () => {
  assert.deepEqual(offeneErwaehnungen('Danke @Nora', true), []);
  assert.deepEqual(offeneErwaehnungen('Danke @Nora', false), ['Nora']);
  assert.deepEqual(offeneErwaehnungen('Danke @Nora ', true), ['Nora']);
});
