import assert from 'node:assert/strict';
import test from 'node:test';
import { anzeigeName } from '../src/lib/protokollNamen';

const PERSONEN = [{ login: 'Lea.Leiterin@stamm-phoenix.de', name: 'Lea Leiterin' }];

test('a known login shows the name of the person, whatever its case', () => {
  assert.equal(anzeigeName('lea.leiterin@stamm-phoenix.de', PERSONEN), 'Lea Leiterin');
});

test('an unknown login becomes a readable name instead of an address', () => {
  assert.equal(anzeigeName('paula.protokoll@stamm-phoenix.de', PERSONEN), 'Paula Protokoll');
  assert.equal(anzeigeName('stavo@stamm-phoenix.de'), 'Stavo');
});

test('an empty login stays empty', () => {
  assert.equal(anzeigeName(' '), '');
});
