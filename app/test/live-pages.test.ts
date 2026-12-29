import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LivePageCache } from '../src/lib/server/livePageCache';
import { LivePosts } from '../src/lib/server/livePosts';
import { CDN_CACHE_CONTROL, protectAnswer } from '../src/lib/server/cacheControl';
import { liveCacheHeaders, livePagePath, servePublic } from '../src/lib/server/livePages';
import { routes } from '../src/lib/server/static';
import { requestSiteRebuild } from '../../api/lib/site-rebuild';
import * as publicContent from '../../api/lib/public-content';

const previous = process.env.LIVE_PUBLIC_PAGES;
beforeAll(() => void (process.env.LIVE_PUBLIC_PAGES = '1'));
afterAll(() => {
  if (previous === undefined) delete process.env.LIVE_PUBLIC_PAGES;
  else process.env.LIVE_PUBLIC_PAGES = previous;
});

const policy = "script-src 'self'";
/** A build with a post, which may be removed after it was baked. */
const root = mkdtempSync(join(tmpdir(), 'live-pages-'));
mkdirSync(join(root, 'blog/9'), { recursive: true });
writeFileSync(join(root, 'blog/9/index.html'), 'baked post');
writeFileSync(join(root, 'blog/index.html'), 'baked blog');
writeFileSync(join(root, '404.html'), 'not found');
writeFileSync(
  join(root, 'staticwebapp.config.json'),
  JSON.stringify({ globalHeaders: { 'Content-Security-Policy': policy } })
);
afterAll(() => rmSync(root, { recursive: true }));

const rendered: string[] = [];
const cache = new LivePageCache({
  now: () => 0,
  render: async (path) => {
    rendered.push(path);
    return { status: 200, body: `live ${path}` };
  },
});
const posts = new LivePosts({
  render: async (path) => ({ status: 200, body: `live ${path}`, version: '1' }),
  readVersion: async () => '1',
});
const ask = (path: string, init?: RequestInit): Promise<Response> =>
  servePublic(
    new Request(`https://www.stamm-phoenix.de${path}`, init),
    { pages: cache, posts },
    root
  );

test('only listed public pages are live', () => {
  expect(livePagePath('/')).toBe('/');
  expect(livePagePath('/blog')).toBe('/blog/');
  expect(livePagePath('/blog/12')).toBe('/blog/12/');
  for (const path of [
    '/leitendenbereich',
    '/leitendenbereich/blog/',
    '/mitgliederbereich/',
    '/nikolaus/termin/',
    '/abstimmung/',
    '/reisetagebuch/',
    '/essensplanung/',
    '/blog/beitrag/',
    '/blog/012/',
    '/blog/1/2/',
    '//blog/',
    '/Blog/',
    '/api/blog',
    '/.auth/me',
  ])
    expect(livePagePath(path), path).toBeUndefined();
  // No live page is one that the route table keeps out of caches or behind the login
  for (const { route, headers, allowedRoles } of routes.routes ?? [])
    if (allowedRoles || headers?.['Cache-Control']?.includes('no-store'))
      expect(livePagePath(route.replaceAll('*', '1')), route).toBeUndefined();
});

test('the address is the only thing a page depends on', async () => {
  const plain = await ask('/aktionen');
  const personal = await ask('/aktionen/?gruppe=rover&token=geheim', {
    headers: { cookie: 'lw_session=x', 'x-forwarded-host': 'example.org' },
  });
  expect(await personal.text()).toBe(await plain.text());
  expect(rendered.filter((path) => path.startsWith('/aktionen'))).toEqual(['/aktionen/']);
  for (const [name, value] of Object.entries(liveCacheHeaders(60_000)))
    expect(personal.headers.get(name), name).toBe(value);
  expect(personal.headers.get('content-security-policy')).toBe(policy);
  expect(personal.headers.has('set-cookie')).toBe(false);
});

test('an unchanged page is not sent again', async () => {
  const etag = (await ask('/downloads/')).headers.get('etag')!;
  for (const tag of [etag, `"x", ${etag}`]) {
    const again = await ask('/downloads/', { headers: { 'if-none-match': tag } });
    expect([again.status, await again.text()]).toEqual([304, '']);
    expect(again.headers.get('content-security-policy')).toBe(policy);
  }
  expect((await ask('/downloads/', { headers: { 'if-none-match': '"x"' } })).status).toBe(200);
  const head = await ask('/downloads/', { method: 'HEAD' });
  expect(await head.text()).toBe('');
  expect(head.headers.get('content-security-policy')).toBe(policy);
});

interface Replica {
  ask: (path: string, init?: RequestInit) => Promise<Response>;
  pages: LivePageCache;
}

interface Site {
  /** What the database says, for every replica; 500 is a failure */
  answer: { status: number };
  clock: { now: number };
  /** A server with a baked post 9, as after a start: nothing rendered yet */
  replica: () => Replica;
}

function site(status: number): Site {
  const answer = { status };
  const clock = { now: 0 };
  const now = (): number => clock.now;
  const render = async (
    path: string
  ): Promise<{ status: number; body: string; version: string }> => ({
    status: answer.status,
    body: `live ${path}`,
    version: '1',
  });
  const replica = (): Replica => {
    const pages = new LivePageCache({ now, render });
    const posts = new LivePosts({ now, render, readVersion: async () => '1' });
    return {
      pages,
      ask: (path, init) =>
        servePublic(
          new Request(`https://www.stamm-phoenix.de${path}`, init),
          { pages, posts },
          root
        ),
    };
  };
  return { answer, clock, replica };
}

test('a removed post answers 404, but only as long as the database confirms it', async () => {
  const { answer, clock, replica } = site(404);
  const { ask } = replica();
  const expectWithoutPost = async (status: number, retryAfter: string | null): Promise<void> => {
    const response = await ask('/blog/9/');
    expect([response.status, await response.text()]).toEqual([status, 'not found']);
    expect(response.headers.get('content-security-policy')).toBe(policy);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.has(CDN_CACHE_CONTROL)).toBe(false);
    expect(response.headers.get('retry-after')).toBe(retryAfter);
  };
  await expectWithoutPost(404, null);
  // It may have been published again since: neither 404 nor any old or baked text
  answer.status = 500;
  for (const pause of [0, 2 * 60_000, 60 * 60_000]) {
    clock.now += pause;
    await expectWithoutPost(503, '15');
  }
  answer.status = 200;
  clock.now += 15_000;
  const again = await ask('/blog/9/');
  expect([again.status, await again.text()]).toEqual([200, 'live /blog/9/']);
});

test('after a start the baked copy of a post never stands in for an unknown state', async () => {
  const { ask } = site(500).replica();
  const response = await ask('/blog/9/');
  expect([response.status, await response.text()]).toEqual([503, 'not found']);
  expect(response.headers.get('content-security-policy')).toBe(policy);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('retry-after')).toBe('15');
  // Other spellings lead to the same file
  for (const path of ['/blog/9/index.html', '/blog/9/index', '/blog/%39/', '/blog//9/'])
    expect((await ask(path)).status, path).toBe(404);
  // The overview keeps its fallback
  const overview = await ask('/blog/');
  expect([overview.status, await overview.text()]).toEqual([200, 'baked blog']);
  expect(overview.headers.get('cache-control')).toBe('no-store');
  expect(overview.headers.get('content-security-policy')).toBe(policy);
});

test('a post removed on one replica is gone on the other at once, whatever its age there', async () => {
  for (const age of [0, 1_000, 59_000, 2 * 60_000, 60 * 60_000]) {
    const { answer, clock, replica } = site(200);
    const [a, b] = [replica(), replica()];
    const seen = await b.ask('/blog/9/');
    expect([seen.status, await seen.text()]).toEqual([200, 'live /blog/9/']);
    expect(seen.headers.get('content-security-policy')).toBe(policy);
    // Nothing that a browser or Cloudflare could keep or have confirmed
    expect(seen.headers.get('cache-control')).toBe('no-store');
    expect(seen.headers.has(CDN_CACHE_CONTROL)).toBe(false);
    expect(seen.headers.has('etag')).toBe(false);
    clock.now += age;
    answer.status = 404;
    // Only the replica with the Pflege form hears of the change
    a.pages.invalidate();
    expect((await a.ask('/blog/9/')).status).toBe(404);
    const removed = await b.ask('/blog/9/', { headers: { 'if-none-match': '*' } });
    expect([removed.status, await removed.text()], `${age}`).toEqual([404, 'not found']);
  }
});

test('a post that was shown before is not shown while nobody can tell its state', async () => {
  for (const age of [0, 2 * 60_000]) {
    const { answer, clock, replica } = site(200);
    const { ask } = replica();
    expect((await ask('/blog/9/')).status).toBe(200);
    answer.status = 500;
    clock.now += age;
    const unknown = await ask('/blog/9/');
    expect([unknown.status, await unknown.text()]).toEqual([503, 'not found']);
  }
});

test('shared caches get the rest of the minute, not a new one with every answer', async () => {
  const { clock, replica } = site(200);
  const { ask } = replica();
  const etag = (await ask('/blog/')).headers.get('etag')!;
  for (const [now, seconds] of [
    [0, 60],
    [30_500, 29],
    [59_000, 1],
    [59_999, 0],
  ]) {
    clock.now = now;
    const page = await ask('/blog/');
    const confirmed = await ask('/blog/', { headers: { 'if-none-match': etag } });
    expect([page.status, confirmed.status]).toEqual([200, 304]);
    for (const { headers } of [page, confirmed]) {
      expect(headers.get('cache-control')).toBe('public, max-age=0');
      const cdn = headers.get(CDN_CACHE_CONTROL)!.split(', ');
      expect(cdn).toEqual([
        'public',
        `max-age=${seconds}`,
        'stale-while-revalidate=60',
        'stale-if-error=3600',
      ]);
    }
  }
});

test('Cloudflare gets no permission of its own for a page behind the login, as on Dev', async () => {
  const page = await site(200).replica().ask('/blog/');
  expect(page.headers.has(CDN_CACHE_CONTROL)).toBe(true);
  protectAnswer('/blog/', page);
  expect(page.headers.get('cache-control')).toBe('no-store');
  expect(page.headers.has(CDN_CACHE_CONTROL)).toBe(false);
});

test('a copy that only stands in is neither cached nor confirmed', async () => {
  for (const pause of [2 * 60_000, 60 * 60_000]) {
    const { answer, clock, replica } = site(200);
    const { ask } = replica();
    const etag = (await ask('/blog/')).headers.get('etag')!;
    answer.status = 500;
    clock.now += pause;
    for (let visit = 0; visit < 2; visit++) {
      const copy = await ask('/blog/', { headers: { 'if-none-match': etag } });
      expect([copy.status, await copy.text()]).toEqual([200, 'live /blog/']);
      expect(copy.headers.get('content-security-policy')).toBe(policy);
      expect(copy.headers.get('cache-control')).toBe('no-store');
      expect(copy.headers.has(CDN_CACHE_CONTROL)).toBe(false);
      expect(copy.headers.has('etag')).toBe(false);
    }
  }
});

test('without the switch, and for writes, the baked files answer', async () => {
  const before = rendered.length;
  expect((await ask('/', { method: 'POST' })).status).toBe(405);
  process.env.LIVE_PUBLIC_PAGES = '0';
  await ask('/vorstand/');
  process.env.LIVE_PUBLIC_PAGES = '1';
  expect(rendered.length).toBe(before);
});

test('a change in a public Pflege form drops the pages, others do not', async () => {
  const changed = spyOn(publicContent, 'publicContentChanged').mockImplementation(() => undefined);
  const token = process.env.GITHUB_REBUILD_TOKEN;
  delete process.env.GITHUB_REBUILD_TOKEN;
  const context = { log: () => undefined, warn: () => undefined } as never;
  await requestSiteRebuild('aufgaben', context);
  expect(changed).toHaveBeenCalledTimes(0);
  await requestSiteRebuild('blog', context);
  expect(changed).toHaveBeenCalledTimes(1);
  changed.mockRestore();
  if (token !== undefined) process.env.GITHUB_REBUILD_TOKEN = token;
});
