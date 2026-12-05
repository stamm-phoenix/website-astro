import assert from 'node:assert/strict';
import test from 'node:test';
import { validateTeamName } from '../lib/validation/nikolaus-team-name';
import { ValidationError } from '../lib/validation/errors';

function fields(run: () => unknown): Record<string, string> {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof ValidationError) return error.fields;
    throw error;
  }
  assert.fail('expected a ValidationError');
}

test('a team name is trimmed, and an empty one is allowed to remove it', () => {
  assert.deepEqual(validateTeamName({ team: 'A', name: '  Rentiere ' }, ['A', 'B']), {
    team: 'A',
    name: 'Rentiere',
  });
  assert.deepEqual(validateTeamName({ team: 'B', name: '' }, ['A', 'B']), { team: 'B', name: '' });
  // Trailing spaces do not count towards the length
  assert.equal(
    validateTeamName({ team: 'A', name: `${'x'.repeat(30)}   ` }, ['A']).name.length,
    30
  );
});

test('a team name reports its problems at its fields', () => {
  assert.deepEqual(
    fields(() => validateTeamName({ team: 'D', name: 'X' }, ['A', 'B'])),
    { team: 'Dieses Team gibt es an diesem Tag nicht. Bitte lade die Seite neu.' }
  );
  assert.deepEqual(
    fields(() => validateTeamName({ team: 'A', name: 'x'.repeat(31) }, ['A'])),
    { name: 'Der Name darf höchstens 30 Zeichen haben.' }
  );
  assert.deepEqual(
    fields(() => validateTeamName({ team: 'A', name: 7 }, ['A'])),
    { name: 'Bitte gib einen Namen ein oder lass das Feld leer.' }
  );
  assert.deepEqual(
    fields(() => validateTeamName(null, ['A'])),
    {
      team: 'Dieses Team gibt es an diesem Tag nicht. Bitte lade die Seite neu.',
      name: 'Bitte gib einen Namen ein oder lass das Feld leer.',
    }
  );
});
