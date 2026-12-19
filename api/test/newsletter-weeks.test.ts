import assert from 'node:assert/strict';
import { dispatchNewsletter } from '../lib/newsletter-dispatch';
import { seedPreviewNewsletter } from '../lib/db-preview-newsletter';
import { dbTest } from './fixtures/database';

const recipients = async () => ['leitung@example.test'];
const highlights = [{ text: 'Du kannst Anmeldungen bearbeiten.' }];

dbTest('parallel jobs send once and a delayed release appears only next Sunday', async () => {
  const generated: string[][] = [];
  const sent: string[] = [];
  const run = (week: string, ids: string[]) =>
    dispatchNewsletter(
      week,
      ids,
      async (items) => {
        generated.push(items);
        return highlights;
      },
      recipients,
      async (address) => {
        sent.push(address);
      }
    );
  await Promise.all([run('2026-12-20', ['a']), run('2026-12-20', ['a'])]);
  await run('2026-12-20', ['a', 'b']);
  await run('2026-12-27', ['a', 'b']);
  await run('2027-01-03', ['a', 'b']);
  assert.deepEqual(generated, [['a'], ['b']]);
  assert.equal(sent.length, 2);
});

dbTest(
  'a missed generation carries over and ambiguous mail failures never auto-resend',
  async () => {
    await seedPreviewNewsletter();
    await seedPreviewNewsletter();
    let attempts = 0;
    const send = async () => {
      attempts++;
      throw new Error('Connection interrupted after submission');
    };
    await assert.rejects(dispatchNewsletter('2026-12-20', ['a'], async () => [], recipients, send));
    const run = () =>
      dispatchNewsletter(
        '2026-12-27',
        ['a', 'b'],
        async (items) => {
          assert.deepEqual(items, ['a', 'b']);
          return highlights;
        },
        recipients,
        send
      );
    await run();
    await run();
    assert.equal(attempts, 1);
  }
);
