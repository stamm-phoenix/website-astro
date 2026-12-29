import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NeuesteAntwort } from '../src/lib/neuesteAntwort';

test('an answer to an earlier request is dropped once a later one is shown', () => {
  const antworten = new NeuesteAntwort();
  const erste = antworten.sende();
  const zweite = antworten.sende();
  const dritte = antworten.sende();
  assert.equal(zweite(), true);
  assert.equal(erste(), false);
  assert.equal(dritte(), true);
});
