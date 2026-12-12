import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseGastLink } from '../src/lib/reisetagebuchGast';

const GEHEIM = 'Ab3_-'.padEnd(43, 'x');

test('the invitation and the personal link are read from the fragment', () => {
  assert.deepEqual(leseGastLink(`#link=${GEHEIM}`), { art: 'einladung', link: GEHEIM });
  assert.deepEqual(leseGastLink(`#t=${GEHEIM}`), { art: 'persoenlich', token: GEHEIM });
});

test('other fragments, e.g. of the skip link, and broken secrets are no link', () => {
  assert.equal(leseGastLink('#main'), null);
  assert.equal(leseGastLink(''), null);
  assert.equal(leseGastLink('#t=kurz'), null);
  assert.equal(leseGastLink(`#t=${GEHEIM}!`), null);
});
