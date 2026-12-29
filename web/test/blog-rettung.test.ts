import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { keepBlogEntwurf, takeBlogEntwurf } from '../src/lib/blogRettung';
import { awaitRescueAccount, rescuedDialog } from '../src/lib/geretteteEingaben';
import { RESCUE_KEY } from '../src/lib/staffStorageKeys';
import { installDom, reset, signIn, storage } from './fixtures/rettungDom.ts';

// The text of the blog editor across the new login of the iPhone app

let removeDom: () => void = () => {};
before(() => (removeDom = installDom()));
after(() => removeDom());
beforeEach(() => reset('/leitendenbereich/blog/beitrag'));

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

test('legacy drafts without account information are never offered', () => {
  storage.setItem(
    RESCUE_KEY,
    JSON.stringify({
      savedAt: Date.now(),
      path: '/leitendenbereich/blog/beitrag',
      record: 'blog:neu',
      dialog: 'Vertraulicher Titel',
      opening: '',
      fields: [{ key: 'Beitrag#custom', kind: 'custom', value: JSON.stringify(entwurf) }],
    })
  );
  assert.equal(rescuedDialog(Date.now()), null);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
});

test('without an account a draft is not stored', () => {
  signIn(null);
  assert.equal(keepBlogEntwurf(null, entwurf), false);
  assert.equal(storage.getItem(RESCUE_KEY), null);
});

test('an unavailable login cannot confirm the account of a saved draft', async (t) => {
  assert.equal(keepBlogEntwurf(null, entwurf), true);
  signIn(null);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ clientPrincipal: null }));
  assert.equal(await awaitRescueAccount(), false);
  assert.equal(takeBlogEntwurf(null, Date.now()), null);
});
