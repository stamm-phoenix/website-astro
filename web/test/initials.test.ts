import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialsOf } from '../src/lib/initials';

test('initials skip titles before the name', () => {
  assert.equal(initialsOf('Pfarrer Thomas Wimmer'), 'TW');
  assert.equal(initialsOf('Dr. Anna Berger'), 'AB');
});

test('initials of plain names stay as they are', () => {
  assert.equal(initialsOf('Hugo Berendi'), 'HB');
  assert.equal(initialsOf('Maria Anna Schmidt'), 'MA');
  assert.equal(initialsOf('Kim'), 'K');
});

test('a name made only of a title keeps its letter', () => {
  assert.equal(initialsOf('Pfarrer'), 'P');
});
