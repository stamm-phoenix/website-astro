import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { LivePageCache } from '../src/lib/server/livePageCache';
import { LIVE_CACHE_CONTROL, livePagePath, servePublic } from '../src/lib/server/livePages';
import { routes } from '../src/lib/server/static';
import { requestSiteRebuild } from '../../api/lib/site-rebuild';
import * as publicContent from '../../api/lib/public-content';

const previous = process.env.LIVE_PUBLIC_PAGES;
beforeAll(() => void (process.env.LIVE_PUBLIC_PAGES = '1'));
afterAll(() => {
  if (previous === undefined) delete process.env.LIVE_PUBLIC_PAGES;
  else process.env.LIVE_PUBLIC_PAGES = previous;
});

const rendered: string[] = [];
const cache = new LivePageCache({
  render: async (path) => {
    rendered.push(path);
    return path === '/blog/9/' ? { status: 404, body: '' } : { status: 200, body: `live ${path}` };
  },
});
const ask = (path: string, init?: RequestInit): Promise<Response> =>
  servePublic(new Request(`https://www.stamm-phoenix.de${path}`, init), cache);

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

test('a removed post answers 404 and stays out of shared caches', async () => {
  const response = await ask('/blog/9/');
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).not.toBe(LIVE_CACHE_CONTROL);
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
