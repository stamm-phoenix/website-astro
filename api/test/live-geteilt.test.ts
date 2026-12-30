import assert from 'node:assert/strict';
import test from 'node:test';
import { geteilt } from '../lib/live-geteilt';

test('the same version is loaded once, another one again, a failure is not kept', async () => {
  let geladen = 0;
  const lade = async (): Promise<number> => ++geladen;
  assert.deepEqual(await Promise.all([geteilt('a:1', lade), geteilt('a:1', lade)]), [1, 1]);
  assert.equal(await geteilt('a:1', lade), 1);
  assert.equal(await geteilt('a:2', lade), 2);
  await assert.rejects(geteilt('a:3', () => Promise.reject(new Error('database'))));
  assert.equal(await geteilt('a:3', lade), 3);
});

test('entries are forgotten after a moment', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let geladen = 0;
  const lade = async (): Promise<number> => ++geladen;
  await geteilt('b:1', lade);
  await Promise.resolve();
  t.mock.timers.tick(3000);
  assert.equal(await geteilt('b:1', lade), 2);
});
