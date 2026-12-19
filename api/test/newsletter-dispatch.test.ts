import assert from 'node:assert/strict';
import { getDb } from '../lib/db';
import { dispatchNewsletter } from '../lib/newsletter-dispatch';
import type { Highlight } from '../lib/newsletter-model';
import { dbTest } from './fixtures/database';

const highlights: Highlight[] = [{ text: 'Die Anmeldung ist jetzt einfacher.' }];

async function issue(week: string) {
  return getDb()
    .selectFrom('newsletter.issue')
    .selectAll()
    .where('week_start', '=', week)
    .executeTakeFirstOrThrow();
}

async function deliveries(week: string) {
  return getDb()
    .selectFrom('newsletter.delivery')
    .selectAll()
    .where('week_start', '=', week)
    .execute();
}

dbTest(
  'empty Sunday snapshot is frozen and ignores releases arriving later that week',
  async () => {
    let recipientCalls = 0;
    let generationCalls = 0;
    await dispatchNewsletter(
      '2026-12-20',
      [],
      async () => {
        generationCalls++;
        return highlights;
      },
      async () => {
        recipientCalls++;
        return ['lead@example.org'];
      },
      async () => {}
    );

    await dispatchNewsletter(
      '2026-12-20',
      ['late-release'],
      async () => {
        generationCalls++;
        return highlights;
      },
      async () => {
        recipientCalls++;
        return ['lead@example.org'];
      },
      async () => {}
    );

    assert.equal((await issue('2026-12-20')).status, 'empty');
    assert.equal(generationCalls, 0);
    assert.equal(recipientCalls, 0);
  }
);

dbTest(
  'one concise generated issue goes to current recipients once and stores only hashes',
  async () => {
    const sent: string[] = [];
    const generate = async (ids: string[]) => {
      assert.deepEqual(ids, ['release-a', 'release-b']);
      return highlights;
    };
    const recipients = async () => [' Lead@example.org ', 'lead@example.org', 'other@example.org'];
    const send = async (address: string, value: Highlight[]) => {
      assert.deepEqual(value, highlights);
      sent.push(address);
    };

    await dispatchNewsletter('2026-12-20', ['release-a', 'release-b'], generate, recipients, send);
    await dispatchNewsletter(
      '2026-12-20',
      ['release-a', 'release-b', 'late-release'],
      generate,
      recipients,
      send
    );

    assert.deepEqual(sent.sort(), ['lead@example.org', 'other@example.org']);
    const row = await issue('2026-12-20');
    assert.equal(row.status, 'complete');
    assert.deepEqual(JSON.parse(row.entry_ids), ['release-a', 'release-b']);
    assert.deepEqual(JSON.parse(row.highlights!), highlights);
    assert.doesNotMatch(row.recipient_hashes!, /example\.org/);
    assert.deepEqual(
      (await deliveries('2026-12-20')).map((item) => item.status),
      ['sent', 'sent']
    );
  }
);

dbTest('failed highlight generation keeps the snapshot and can be retried', async () => {
  await assert.rejects(
    dispatchNewsletter(
      '2026-12-20',
      ['release-a'],
      async () => {
        throw new Error('model unavailable');
      },
      async () => ['lead@example.org'],
      async () => {}
    ),
    /model unavailable/
  );
  assert.equal((await issue('2026-12-20')).status, 'generation_failed');

  let captured: string[] = [];
  const sent: string[] = [];
  await dispatchNewsletter(
    '2026-12-20',
    ['release-a', 'release-late'],
    async (ids) => {
      captured = ids;
      return highlights;
    },
    async () => ['lead@example.org'],
    async (address) => {
      sent.push(address);
    }
  );
  assert.deepEqual(captured, ['release-a']);
  assert.deepEqual(sent, ['lead@example.org']);
});

dbTest(
  'a safe 429 delivery failure is retried later, while successful recipients are not duplicated',
  async () => {
    const addresses = ['first@example.org', 'second@example.org'];
    await dispatchNewsletter(
      '2026-12-20',
      ['release-a'],
      async () => highlights,
      async () => addresses,
      async (address) => {
        if (address === addresses[0]) {
          throw Object.assign(new Error('throttled'), { statusCode: 429 });
        }
      }
    );
    const firstPass = await deliveries('2026-12-20');
    assert.equal(firstPass.filter((item) => item.status === 'retryable').length, 1);
    assert.equal(firstPass.filter((item) => item.status === 'sent').length, 1);

    // Backdate the retry window without sleeping for the production delay.
    await getDb()
      .updateTable('newsletter.delivery')
      .set({ retry_after: '2020-01-01T00:00:00.000Z' })
      .where(
        'recipient_hash',
        '=',
        firstPass.find((item) => item.status === 'retryable')!.recipient_hash
      )
      .execute();
    const sentAgain: string[] = [];
    await dispatchNewsletter(
      '2026-12-20',
      ['release-a'],
      async () => highlights,
      async () => addresses,
      async (address) => {
        sentAgain.push(address);
      }
    );
    assert.deepEqual(sentAgain, [addresses[0]]);
    assert.equal((await issue('2026-12-20')).status, 'complete');
  }
);

dbTest('invalid week values are rejected before database access', async () => {
  await assert.rejects(
    dispatchNewsletter(
      '2026-12-21',
      [],
      async () => highlights,
      async () => [],
      async () => {}
    ),
    /Sunday/
  );
});
