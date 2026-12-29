import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LivePageCache } from '../src/lib/server/livePageCache';
import {
  LIVE_CACHE_CONTROL,
  POST_CACHE_CONTROL,
  livePagePath,
  servePublic,
} from '../src/lib/server/livePages';
import { routes } from '../src/lib/server/static';
import { requestSiteRebuild } from '../../api/lib/site-rebuild';
import * as publicContent from '../../api/lib/public-content';

const previous = process.env.LIVE_PUBLIC_PAGES;
beforeAll(() => void (process.env.LIVE_PUBLIC_PAGES = '1'));
afterAll(() => {
  if (previous === undefined) delete process.env.LIVE_PUBLIC_PAGES;
  else process.env.LIVE_PUBLIC_PAGES = previous;
});

/** A build with a post, which may be removed after it was baked. */
const root = mkdtempSync(join(tmpdir(), 'live-pages-'));
mkdirSync(join(root, 'blog/9'), { recursive: true });
writeFileSync(join(root, 'blog/9/index.html'), 'baked post');
writeFileSync(join(root, 'blog/index.html'), 'baked blog');
writeFileSync(join(root, '404.html'), 'not found');
afterAll(() => rmSync(root, { recursive: true }));

const rendered: string[] = [];
const cache = new LivePageCache({
  render: async (path) => {
    rendered.push(path);
    return { status: 200, body: `live ${path}` };
  },
});
const ask = (path: string, init?: RequestInit): Promise<Response> =>
  servePublic(new Request(`https://www.stamm-phoenix.de${path}`, init), cache, root);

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
  expect(personal.headers.get('cache-control')).toBe(LIVE_CACHE_CONTROL);
  expect(personal.headers.has('set-cookie')).toBe(false);
});

test('an unchanged page is not sent again', async () => {
  const etag = (await ask('/downloads/')).headers.get('etag')!;
  for (const tag of [etag, `"x", ${etag}`]) {
    const again = await ask('/downloads/', { headers: { 'if-none-match': tag } });
    expect([again.status, await again.text()]).toEqual([304, '']);
  }
  expect((await ask('/downloads/', { headers: { 'if-none-match': '"x"' } })).status).toBe(200);
  expect(await (await ask('/downloads/', { method: 'HEAD' })).text()).toBe('');
});

interface Outage {
  ask: (path: string, init?: RequestInit) => Promise<Response>;
  /** What the rendering answers; 500 is a failure */
  answer: { status: number };
  clock: { now: number };
}

/** A server with a baked post 9, as after a start: nothing rendered yet. */
function outage(status: number): Outage {
  const answer = { status };
  const clock = { now: 0 };
  const pages = new LivePageCache({
    now: () => clock.now,
    render: async (path) => ({ status: answer.status, body: `live ${path}` }),
  });
  return {
    answer,
    clock,
    ask: (path, init) =>
      servePublic(new Request(`https://www.stamm-phoenix.de${path}`, init), pages, root),
  };
}

test('a removed post answers 404 and stays out of shared caches', async () => {
  const { ask, answer, clock } = outage(404);
  const expectGone = async (): Promise<void> => {
    const response = await ask('/blog/9/');
    expect([response.status, await response.text()]).toEqual([404, 'not found']);
    expect(response.headers.get('cache-control')).toBe('no-store');
  };
  await expectGone();
  answer.status = 500;
  for (const pause of [2 * 60_000, 60 * 60_000]) {
    clock.now += pause;
    await expectGone();
  }
});

test('after a start the baked copy of a post never stands in for an unknown state', async () => {
  const { ask } = outage(500);
  const response = await ask('/blog/9/');
  expect([response.status, await response.text()]).toEqual([503, 'not found']);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('retry-after')).toBe('15');
  // Other spellings lead to the same file
  for (const path of ['/blog/9/index.html', '/blog/9/index', '/blog/%39/', '/blog//9/'])
    expect((await ask(path)).status, path).toBe(404);
  // The overview keeps its fallback
  expect(await (await ask('/blog/')).text()).toBe('baked blog');
});

test('a post is not answered from an old copy, which another replica may have seen removed', async () => {
  const { ask, answer, clock } = outage(200);
  expect((await ask('/blog/9/')).headers.get('cache-control')).toBe(POST_CACHE_CONTROL);
  expect(POST_CACHE_CONTROL).not.toContain('stale-if-error');
  answer.status = 500;
  clock.now += 2 * 60_000;
  expect((await ask('/blog/9/')).status).toBe(200);
  clock.now += 60 * 60_000;
  expect((await ask('/blog/9/')).status).toBe(503);
});

test('a copy that only stands in is neither cached nor confirmed', async () => {
  for (const pause of [2 * 60_000, 60 * 60_000]) {
    const { ask, answer, clock } = outage(200);
    const etag = (await ask('/blog/')).headers.get('etag')!;
    answer.status = 500;
    clock.now += pause;
    for (let visit = 0; visit < 2; visit++) {
      const copy = await ask('/blog/', { headers: { 'if-none-match': etag } });
      expect([copy.status, await copy.text()]).toEqual([200, 'live /blog/']);
      expect(copy.headers.get('cache-control')).toBe('no-store');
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
