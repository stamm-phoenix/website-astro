import assert from 'node:assert/strict';
import test from 'node:test';
import * as env from '../lib/environment';
import * as campflow from '../lib/campflow';
import * as mail from '../lib/mail';
import {
  sammelInvitationRecipients,
  sammelInvitationStep,
} from '../lib/sammelbestellung-invitations';
import { getDb } from '../lib/db';
import { getSammelCampaign } from '../lib/sammelbestellung-list';
import { dbTest, recordQueries } from './fixtures/database';
import { sammelCampaign, seedSammel } from './fixtures/sammel';

const SITE = 'https://example.test';

test('deduplicates member and CC addresses and excludes past/future members', () => {
  assert.deepEqual(
    sammelInvitationRecipients(
      [
        { id: '1', primary_email: ' FAMILY@Example.Test ', cc_emails: ['Parent@example.test'] },
        { id: '2', primary_email: 'family@example.test', cc_emails: ['parent@example.test'] },
        { id: '3', primary_email: 'former@example.test', leave_date: '2026-10-01' },
        { id: '4', primary_email: 'future@example.test', join_date: '2026-10-02' },
        { id: '5', primary_email: 'invalid' },
      ],
      '2026-10-01'
    ),
    ['family@example.test', 'parent@example.test']
  );
});

async function stored(): Promise<{ address: string; status: string }[]> {
  return getDb()
    .selectFrom('sammel.invitation')
    .select(['address', 'status'])
    .orderBy('address')
    .execute();
}

dbTest(
  'confirms exact audience, reserves before sending and resumes without duplicates',
  async (t) => {
    await seedSammel([sammelCampaign()], []);
    const campaign = (await getSammelCampaign('1'))!;
    t.mock.method(env, 'getEnvironment', () => 'test-secret-longer-than-thirty-two-characters');
    const contacts = t.mock.method(campflow, 'getCampflowMembers', async () => [
      { id: '1', primary_email: 'one@example.test' },
      { id: '2', primary_email: 'two@example.test' },
    ]);
    const sent: string[] = [];
    let fail = false;
    t.mock.method(mail, 'sendMail', async (to: string) => {
      assert.equal((await stored()).find((row) => row.address === to)?.status, 'attempted');
      sent.push(to);
      if (fail) throw new Error('Unknown mail result');
    });
    const preview = await sammelInvitationStep(campaign, 'preview', SITE);
    assert.equal(preview.total, 2);
    assert.deepEqual(await stored(), []);
    assert.equal(sent.length, 0);
    await assert.rejects(sammelInvitationStep(campaign, 'send', SITE, 'wrong-version'));
    assert.deepEqual(await stored(), []);
    const first = await sammelInvitationStep(campaign, 'send', SITE, preview.version);
    assert.equal(first.sent, 1);
    assert.equal(first.pending, 1);
    fail = true;
    await assert.rejects(sammelInvitationStep(campaign, 'send', SITE));
    const final = await sammelInvitationStep(campaign, 'preview', SITE);
    assert.equal(final.sent, 1);
    assert.equal(final.pending, 0);
    assert.equal(final.uncertain, 1);
    await sammelInvitationStep(campaign, 'send', SITE);
    assert.deepEqual(sent, ['one@example.test', 'two@example.test']);
    assert.equal(contacts.mock.calls.length, 3);
    assert.deepEqual(await stored(), [
      { address: 'one@example.test', status: 'sent' },
      { address: 'two@example.test', status: 'attempted' },
    ]);
  }
);

dbTest('concurrent invitation steps cannot reserve the same recipient twice', async (t) => {
  await seedSammel([sammelCampaign()], []);
  const campaign = (await getSammelCampaign('1'))!;
  t.mock.method(env, 'getEnvironment', () => 'test-secret-longer-than-thirty-two-characters');
  const addresses = ['one@example.test', 'two@example.test', 'three@example.test'];
  t.mock.method(campflow, 'getCampflowMembers', async () =>
    addresses.map((address, index) => ({ id: String(index), primary_email: address }))
  );
  const send = t.mock.method(mail, 'sendMail', async () => undefined);
  const { version } = await sammelInvitationStep(campaign, 'preview', SITE);
  // Two tabs confirm the same audience at once: one list, every address once
  await Promise.all(
    Array.from({ length: 2 }, () => sammelInvitationStep(campaign, 'send', SITE, version))
  );
  await Promise.all(Array.from({ length: 4 }, () => sammelInvitationStep(campaign, 'send', SITE)));
  const recipients = send.mock.calls.map((call) => call.arguments[0]);
  assert.deepEqual([...recipients].sort(), [...addresses].sort());
  assert.equal((await sammelInvitationStep(campaign, 'preview', SITE)).sent, 3);
});

dbTest('invitations keep addresses apart that only the database collation equates', async (t) => {
  await seedSammel([sammelCampaign()], []);
  const campaign = (await getSammelCampaign('1'))!;
  t.mock.method(env, 'getEnvironment', () => 'test-secret-longer-than-thirty-two-characters');
  t.mock.method(campflow, 'getCampflowMembers', async () => [
    { id: '1', primary_email: 'familie@straße.de' },
    { id: '2', primary_email: 'familie@strasse.de' },
  ]);
  const send = t.mock.method(mail, 'sendMail', async () => undefined);
  const { version } = await sammelInvitationStep(campaign, 'preview', SITE);
  await sammelInvitationStep(campaign, 'send', SITE, version);
  await sammelInvitationStep(campaign, 'send', SITE);
  assert.deepEqual(send.mock.calls.map((call) => call.arguments[0]).sort(), [
    'familie@strasse.de',
    'familie@straße.de',
  ]);
});

dbTest('keeps a reservation when the database connection drops before its reply', async (t) => {
  await seedSammel([sammelCampaign()], []);
  const campaign = (await getSammelCampaign('1'))!;
  t.mock.method(env, 'getEnvironment', () => 'test-secret-longer-than-thirty-two-characters');
  t.mock.method(campflow, 'getCampflowMembers', async () => [
    { id: '1', primary_email: 'one@example.test' },
    { id: '2', primary_email: 'two@example.test' },
  ]);
  const send = t.mock.method(mail, 'sendMail', async () => undefined);
  const { version } = await sammelInvitationStep(campaign, 'preview', SITE);
  const executor = getDb().getExecutor();
  const execute = executor.executeQuery.bind(executor);
  const connectionLost = Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' });
  const query = t.mock.method(
    executor,
    'executeQuery',
    async (...args: Parameters<typeof execute>) => {
      const result = await execute(...args);
      // SQL Server committed the reservation before the application lost the reply.
      if (args[0].sql.includes('UPDATE next SET status')) throw connectionLost;
      return result;
    }
  );
  await assert.rejects(sammelInvitationStep(campaign, 'send', SITE, version), connectionLost);
  query.mock.restore();

  assert.equal(send.mock.calls.length, 0);
  assert.deepEqual(await sammelInvitationStep(campaign, 'preview', SITE), {
    total: 2,
    pending: 1,
    sent: 0,
    uncertain: 1,
    started: true,
  });
  assert.deepEqual(await sammelInvitationStep(campaign, 'send', SITE), {
    total: 2,
    pending: 0,
    sent: 1,
    uncertain: 1,
    started: true,
  });
  assert.deepEqual(
    send.mock.calls.map((call) => call.arguments[0]),
    ['two@example.test']
  );
});

dbTest('loads one count row for a confirmed audience of 500 recipients', async (t) => {
  await seedSammel([sammelCampaign()], []);
  const campaign = (await getSammelCampaign('1'))!;
  t.mock.method(env, 'getEnvironment', () => 'test-secret-longer-than-thirty-two-characters');
  const contacts = t.mock.method(campflow, 'getCampflowMembers', async () =>
    Array.from({ length: 500 }, (_, index) => ({
      id: String(index),
      primary_email: `recipient${index}@example.test`,
    }))
  );
  const send = t.mock.method(mail, 'sendMail', async () => undefined);
  const preview = await sammelInvitationStep(campaign, 'preview', SITE);
  assert.equal(preview.started, false);
  assert.equal(preview.total, 500);
  const counts = { total: 500, pending: 499, sent: 1, uncertain: 0 };
  assert.deepEqual(await sammelInvitationStep(campaign, 'send', SITE, preview.version), {
    ...counts,
    started: true,
  });

  const queries = recordQueries(t);
  assert.deepEqual(await sammelInvitationStep(campaign, 'preview', SITE), {
    ...counts,
    started: true,
  });
  assert.deepEqual(
    queries.map((query) => query.rows),
    [[counts]]
  );
  assert.equal(contacts.mock.calls.length, 2);
  assert.equal(send.mock.calls.length, 1);
});
