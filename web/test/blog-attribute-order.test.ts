import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOMParser } from 'linkedom';
import { sanitizeBlogContent, toCanonicalBlogHtml } from '../src/lib/blog';
import { setServerHtmlParser } from '../src/lib/html';

// Like the build: linkedom writes attributes in the reverse order of a browser
setServerHtmlParser(new DOMParser() as unknown as Parameters<typeof setServerHtmlParser>[0]);

test('public images keep one attribute order, the same in the build and in the browser', () => {
  const html = sanitizeBlogContent(
    '<p>Text</p><img height="10" alt="Zelt" src="/api/blog/1/bilder/bild-1.jpg?w=1600" width="20">'
  );
  assert.equal(
    html,
    '<p>Text</p><img src="/api/blog/1/bilder/bild-1.jpg?w=1600" alt="Zelt" width="20" height="10" loading="lazy" decoding="async">'
  );
});

test('links keep one attribute order', () => {
  assert.equal(
    sanitizeBlogContent('<p><a rel="x" href="https://example.org/a">Link</a></p>'),
    '<p><a href="https://example.org/a" rel="noopener noreferrer">Link</a></p>'
  );
});

test('canonical images stay a single placeholder', () => {
  assert.equal(
    toCanonicalBlogHtml('<p>Text</p><img data-bild="bild-1.jpg">'),
    '<p>Text</p><img data-bild="bild-1.jpg">'
  );
});
