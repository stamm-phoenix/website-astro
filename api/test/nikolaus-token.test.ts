import assert from 'node:assert/strict';
import test from 'node:test';
import { hashToken, sameTokenHash } from '../lib/nikolaus-token';

test('hashes compare as equals only when they are the same SHA-256', () => {
  const hash = hashToken('secret');
  assert.equal(hash.length, 64);
  assert.equal(sameTokenHash(hash, hashToken('secret')), true);
  assert.equal(sameTokenHash(hash, hashToken('Secret')), false);
  assert.equal(sameTokenHash(hash, hash.slice(0, 62)), false);
  assert.equal(sameTokenHash('', ''), false);
  assert.equal(sameTokenHash(hash, hashToken('other')), false);
  assert.equal(sameTokenHash(hash, hashToken('')), false);
});
