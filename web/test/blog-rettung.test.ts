import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { keepBlogEntwurf, readBlogEntwurf } from '../src/lib/blogRettung';
import { awaitRescueAccount, hasLegacyRescue, rescuedDialog } from '../src/lib/geretteteEingaben';
import { LEGACY_RESCUE_KEY, RESCUE_KEY } from '../src/lib/staffStorageKeys';
import { installDom, reset, signIn, storage } from './fixtures/rettungDom.ts';

// The text of the blog editor across the new login of the iPhone app

let removeDom: () => void = () => {};
before(() => (removeDom = installDom()));
after(() => removeDom());
beforeEach(() => reset('/leitendenbereich/blog/beitrag'));

function takeBlogEntwurf(postId: string | null, now: number) {
  const kept = readBlogEntwurf(postId, now);
  kept?.consume();
  return kept?.value ?? null;
}

const entwurf = {
  etag: 'v1',
  form: { title: 'Pfingstlager', date: '2026-05-23', published: false, content: '<p>Text</p>' },
  feedback: 'Bitte Fotos ergänzen',
};

test('the text of a post comes back once, with the version it was written on', () => {
  assert.equal(keepBlogEntwurf('7', entwurf), true);
  assert.equal(rescuedDialog(Date.now()), 'Beitrag „Pfingstlager“');
  assert.equal(takeBlogEntwurf('8', Date.now()), null);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
  assert.deepEqual(takeBlogEntwurf('7', Date.now()), entwurf);
  assert.equal(takeBlogEntwurf('7', Date.now()), null);
});

test('an hour later the text is gone', () => {
  keepBlogEntwurf(null, entwurf);
  assert.equal(takeBlogEntwurf(null, Date.now() + 61 * 60_000), null);
});

test('a new post is only offered to the account that wrote it', () => {
  assert.equal(keepBlogEntwurf(null, entwurf), true);
  signIn(null);
  assert.equal(rescuedDialog(Date.now()), null);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
  signIn('andere-person');
  assert.equal(rescuedDialog(Date.now()), null);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
  signIn('user-1');
  assert.deepEqual(takeBlogEntwurf(null, Date.now()), entwurf);
});

test('a draft from before the rollout remains private and intact until it expires', async () => {
  const savedAt = Date.now();
  const raw = JSON.stringify({
    savedAt,
    path: '/leitendenbereich/blog/beitrag',
    record: 'blog:neu',
    dialog: 'Vertraulicher Titel',
    opening: '',
    fields: [{ key: 'Beitrag#custom', kind: 'custom', value: JSON.stringify(entwurf) }],
  });
  storage.setItem(LEGACY_RESCUE_KEY, raw);
  assert.equal(await awaitRescueAccount(), true);
  assert.equal(hasLegacyRescue(savedAt), true);
  assert.equal(rescuedDialog(savedAt), null);
  assert.equal(takeBlogEntwurf(null, savedAt), null);
  assert.equal(storage.getItem(LEGACY_RESCUE_KEY), raw);

  assert.equal(keepBlogEntwurf(null, entwurf), true);
  assert.deepEqual(takeBlogEntwurf(null, savedAt), entwurf);
  assert.equal(storage.getItem(LEGACY_RESCUE_KEY), raw);

  assert.equal(hasLegacyRescue(savedAt + 61 * 60_000), false);
  assert.equal(storage.getItem(LEGACY_RESCUE_KEY), null);
});

test('without an account a draft is not stored', () => {
  signIn(null);
  assert.equal(keepBlogEntwurf(null, entwurf), false);
  assert.equal(storage.length, 0);
});

test('an auth outage keeps the draft until its owner can be verified', async (t) => {
  assert.equal(keepBlogEntwurf(null, entwurf), true);
  const stored = [...storage.entries];
  signIn(null);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  assert.equal(await awaitRescueAccount(), false);
  assert.equal(rescuedDialog(Date.now()), null);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
  assert.deepEqual([...storage.entries], stored);
  signIn('andere-person');
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
  signIn('user-1');
  assert.deepEqual(takeBlogEntwurf(null, Date.now()), entwurf);
});

test('a damaged current copy does not destroy a readable older blog draft', () => {
  assert.equal(keepBlogEntwurf(null, entwurf), true);
  const [key, json] = [...storage.entries][0];
  const draft = JSON.parse(json);
  storage.setItem(RESCUE_KEY, JSON.stringify({ ...draft, savedAt: draft.savedAt - 1 }));
  draft.fields[0].value = '{kaputt';
  storage.setItem(key, JSON.stringify(draft));

  const kept = readBlogEntwurf(null, Date.now());
  assert.deepEqual(kept?.value, entwurf);
  assert.equal(storage.length, 2);
  kept?.consume();
  assert.equal(storage.getItem(RESCUE_KEY), null);
  assert.ok(storage.getItem(key));
  assert.equal(readBlogEntwurf(null, Date.now()), null);
});
