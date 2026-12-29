import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { keepBlogEntwurf, takeBlogEntwurf } from '../src/lib/blogRettung';
import { rescuedDialog } from '../src/lib/geretteteEingaben';
import { installDom, reset } from './fixtures/rettungDom.ts';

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
