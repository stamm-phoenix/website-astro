import assert from 'node:assert/strict';
import test from 'node:test';
import { listenFilter } from '../src/lib/listenFilter';

test('a search combines words across fields in either order and ignores accents', () => {
  const match = listenFilter('  STRASSE  muller ');
  assert.ok(match('Müller Hauptstraße'));
  assert.ok(!match('Müller am Markt'));
  assert.ok(listenFilter('  ')(''));
  assert.ok(listenFilter('PM-42')('PM-42 Druckproblem'));
  assert.ok(!listenFilter('PM-42')('PM-142 Druckproblem'));
});
