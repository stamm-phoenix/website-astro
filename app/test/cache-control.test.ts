import { expect, test } from 'bun:test';
import { protectedCacheControl } from '../src/lib/server/cacheControl';

const PHOTO = '/api/intern/reisetagebuch/1/fotos/2';
const PRIVATE = 'private, max-age=86400, immutable';

test('the browser keeps the files whose endpoint of the Leitendenbereich allows it', () => {
  expect(protectedCacheControl(PHOTO, 200, PRIVATE)).toBe(PRIVATE);
  expect(protectedCacheControl(PHOTO, 304, PRIVATE)).toBe(PRIVATE);
  expect(
    protectedCacheControl('/api/intern/karte/hell/1/2/3.png', 200, 'private, max-age=60')
  ).toBe('private, max-age=60');
});

test('errors, parts and answers without a time are not stored', () => {
  for (const status of [206, 302, 400, 401, 403, 404, 416, 500, 503])
    expect(protectedCacheControl(PHOTO, status, PRIVATE)).toBe('no-store');
  for (const wanted of [null, '', 'private', 'no-store', 'private, no-store, max-age=60'])
    expect(protectedCacheControl(PHOTO, 200, wanted)).toBe('no-store');
});

test('a shared cache such as Cloudflare never gets a protected file', () => {
  const wanted = [
    'public, max-age=60',
    'max-age=60',
    'max-age=60, private',
    'private, public, max-age=60',
    'private, max-age=60, s-maxage=60',
  ];
  for (const path of ['/api/intern/foto.jpg', PHOTO])
    for (const value of wanted) expect(protectedCacheControl(path, 200, value)).toBe('no-store');
});

test('pages, the login and public routes stay as they were', () => {
  for (const path of [
    '/leitendenbereich',
    '/leitendenbereich/bild.jpg',
    '/.auth/me',
    '/api/blog/1/bild.jpg',
    '/api/internes',
    '/api/intern/%2e%2e/blog',
    '/%61pi/intern/x',
  ])
    expect(protectedCacheControl(path, 200, PRIVATE)).toBe('no-store');
});
