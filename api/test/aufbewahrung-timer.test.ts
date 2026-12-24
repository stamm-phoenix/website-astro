import assert from 'node:assert/strict';
import test from 'node:test';
import { InvocationContext, type Timer } from '@azure/functions';
import * as anwesenheit from '../lib/anwesenheit';
import * as essen from '../lib/essen-aufbewahrung';
import * as problem from '../lib/problemmeldungen';
import * as schnupper from '../lib/schnupperanfragen';
import { essensplanungAufbewahrungTimer } from '../timers/essensplanung-aufbewahrung';

const SWITCH = 'ESSENSPLANUNG_AUFBEWAHRUNG_ENABLED';

test('the nightly job runs every retention, also when the first one fails', async (t) => {
  t.after(() => delete process.env[SWITCH]);
  const planungen = t.mock.method(essen, 'raeumeAuf', async () => {
    throw new Error('Name in a SQL error');
  });
  const namen = t.mock.method(anwesenheit, 'anonymizeExpired', async () => 3);
  const anfragen = t.mock.method(schnupper, 'purgeExpiredSchnupperAnfragen', async () => 2);
  const meldungen = t.mock.method(problem, 'purgeExpiredProblemMeldungen', async () => 1);
  const lines: string[] = [];
  const context = new InvocationContext({
    functionName: 'aufbewahrung-test',
    logHandler: (_level, ...args) => void lines.push(args.join(' ')),
  });

  await essensplanungAufbewahrungTimer({} as Timer, context);
  assert.equal(namen.mock.callCount(), 0);

  process.env[SWITCH] = 'true';
  await assert.rejects(essensplanungAufbewahrungTimer({} as Timer, context), /Retention failed/);
  assert.equal(planungen.mock.callCount(), 1);
  assert.equal(namen.mock.callCount(), 1);
  assert.equal(anfragen.mock.callCount(), 1);
  assert.equal(meldungen.mock.callCount(), 1);
  assert.ok(!lines.join().includes('SQL'));
  assert.ok(lines.includes('[anwesenheit-aufbewahrung] {"anonymisiert":3}'));
  assert.ok(lines.includes('[schnupperanfragen-aufbewahrung] {"geloescht":2}'));
});
