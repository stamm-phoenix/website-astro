import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { STALE_HEADER, STALE_OK_HEADER } from '../../api/lib/external-copy-headers';
import type { ClientPrincipal } from '../../api/lib/staff-principal-model';
import { initialAnswer } from '../../web/src/lib/initialAnswers';
import { staffPageRequests } from '../../web/src/lib/staffPageRequests';
import { arrivesLate } from '../../web/src/lib/lateAnswers';
import {
  initialRequests,
  loadInitialAnswers,
  renderWith,
  respondWith,
} from '../src/lib/server/initialAnswers';
import { earlyStaffRequests, openingRequests } from '../src/lib/earlyStaffRequests';
import { DETAIL_PAGES, MOVED_PAGES } from '../src/lib/staffPages';

const principal = {
  userId: 'lea',
  userDetails: 'lea',
  userRoles: [],
} as unknown as ClientPrincipal;
const url = new URL('https://example.org/leitendenbereich');

function eventOf(
  path: string,
  method = 'GET',
  headers: Record<string, string> = {}
): Parameters<typeof initialRequests>[0] {
  const address = new URL(path, url);
  return {
    url: address,
    request: new Request(address, { method, headers }),
    route: { id: path },
  } as unknown as Parameters<typeof initialRequests>[0];
}

test('the HTML waits only for answers in time; the rest is asked once and follows', async () => {
  const requests = staffPageRequests('/leitendenbereich', url);
  const asked: [string, Record<string, string>][] = [];
  let answerLate: () => void = () => {};
  const late = new Promise<Response>((resolve) => {
    answerLate = () => resolve(Response.json({ late: true }));
  });
  const { answers, late: following } = await loadInitialAnswers(
    requests,
    principal,
    (path, headers) => {
      asked.push([path, headers]);
      if (path.endsWith('/aufgaben')) return Promise.resolve(Response.json({ tasks: [] }));
      if (path.endsWith('/aktionen'))
        return Promise.resolve(Response.json([], { headers: { [STALE_HEADER]: '1' } }));
      if (path.endsWith('/belege')) return late;
      if (path.endsWith('/zuletzt')) return Promise.reject(new Error('lost'));
      if (path.endsWith('/haeufig')) return Promise.resolve(new Response('<html>'));
      return Promise.resolve(Response.json({ error: {} }, { status: 403 }));
    },
    20
  );
  expect(answers).toEqual({
    '/.auth/me': { data: { clientPrincipal: principal }, outdated: false },
    '/api/intern/pflege/aufgaben': { data: { tasks: [] }, outdated: false },
    '/api/intern/aktionen': { data: [], outdated: true },
  });
  expect(asked.map(([path]) => path)).not.toContain('/.auth/me');
  expect(asked.find(([path]) => path.endsWith('/aufgaben'))?.[1]).toEqual({
    [STALE_OK_HEADER]: '1',
  });
  // A failed request is not waited for: the page asks itself
  expect(following.map(({ url }) => url)).toEqual(['/api/intern/pflege/belege']);
  answerLate();
  expect(await following[0].answer).toEqual({ data: { late: true }, outdated: false });
  expect(Object.keys(answers)).toHaveLength(3);
  expect(asked.filter(([path]) => path.endsWith('/belege'))).toHaveLength(1);
});

test('only pages rendered with data ask ahead, a prefetch nothing that writes', () => {
  const sources = (...of: Parameters<typeof eventOf>): string[] =>
    initialRequests(eventOf(...of), ['team_leitende']).map(({ source }) => source);
  expect(sources('/leitendenbereich/blog')).toContain('blog');
  expect(sources('/leitendenbereich')).toContain('essensplanungMeine');
  expect(sources('/leitendenbereich', 'GET', { 'sec-purpose': 'prefetch' })).not.toContain(
    'essensplanungMeine'
  );
  expect(sources('/leitendenbereich/kostenstellen')).not.toContain('kostenstellen');
  expect(sources('/leitendenbereich/blog', 'HEAD')).toEqual([]);
  expect(sources('/leitendenbereich/protokolle/protokoll?id=1')).toEqual([]);
});

const PAGE =
  '<body><div>Seite<script nonce="abc">\n\t\t{\n\t\t\t__sveltekit_1ab = {};</script></div></body>';
type Load = Parameters<typeof renderWith>[0];
const rendered =
  (html: string): Parameters<typeof respondWith>[1] =>
  (transform) =>
    new Response(transform({ html }), { headers: { etag: 'x' } });

test('the data stands before the start of the app and cannot end its element', async () => {
  const data = { text: '</script><script>alert(1)</script> $& $1' };
  for (const html of [PAGE, PAGE.replace(' nonce="abc"', '')]) {
    const load: Load = { answers: { '/api/x': { data, outdated: false } }, late: [] };
    const page = await (await respondWith(load, rendered(html))).text();
    const [, json] = /<script type="application\/json" id="phoenix-initial">(.*?)<\/script>/.exec(
      page
    )!;
    expect(JSON.parse(json)['/api/x'].data).toEqual(data);
    expect(page.indexOf('phoenix-initial')).toBeLessThan(page.indexOf('__sveltekit_1ab'));
    expect(page.replace(/<script type="application\/json".*?<\/script>/, '')).toBe(html);
  }
});

test('the page is sent at once and a late answer follows with the nonce of the page', async () => {
  let arrive: (data: unknown) => void = () => {};
  const answer = new Promise<{ data: unknown; outdated: boolean }>(
    (resolve) => (arrive = (data) => resolve({ data, outdated: true }))
  );
  const load: Load = {
    answers: {},
    late: [
      { url: '/api/x', staleOk: true, answer },
      { url: '/api/failed', staleOk: false, answer: Promise.resolve(undefined) },
    ],
  };
  const response = await respondWith(load, rendered(PAGE));
  expect(response.headers.has('etag')).toBe(false);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let page = '';
  while (!page.includes('phoenixLate["/api/failed"]()')) page += (await reader.read()).value;
  expect(page).toContain('Seite');
  expect(page).not.toContain('phoenixLate["/api/x"](');
  arrive('</script>$&');
  for (let part = await reader.read(); !part.done; part = await reader.read()) page += part.value;
  expect(page).toEndWith(
    '<script nonce="abc">phoenixLate["/api/x"]({"data":"\\u003c/script>$&","outdated":true})</script>'
  );
  expect(page.match(/<script(?! nonce="abc"| type="application\/json")/g)).toBeNull();
});

test('nothing follows a response without the app, and leaving the page ends the waiting', async () => {
  const late = [{ url: '/api/x', staleOk: true, answer: new Promise<undefined>(() => {}) }];
  const error = await respondWith({ answers: {}, late }, rendered('Fehler'));
  expect(await error.text()).toBe('Fehler');
  const reader = (await respondWith({ answers: {}, late }, rendered(PAGE))).body!.getReader();
  await reader.read();
  await reader.cancel();
  expect((await reader.read()).done).toBe(true);
});

test('the answers are visible only inside the render they belong to', async () => {
  const seen = await Promise.all(
    ['a', 'b'].map((name) => {
      const late = [{ url: `/api/${name}`, staleOk: true, answer: Promise.resolve(undefined) }];
      return renderWith(
        { answers: { '/api/x': { data: name, outdated: false } }, late },
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return [initialAnswer('/api/x')?.data, arrivesLate('/api/a'), arrivesLate('/api/b')];
        }
      );
    })
  );
  expect(seen).toEqual([
    ['a', true, false],
    ['b', false, true],
  ]);
  expect(initialAnswer('/api/x')).toBeUndefined();
  expect(arrivesLate('/api/a')).toBe(false);
});

test('a page rendered with data shows its content on the server', () => {
  for (const [path, { initialData }] of Object.entries(MOVED_PAGES)) {
    const detail = DETAIL_PAGES.find(({ page }) => page === path);
    const route = detail ? `${detail.parent}/[id]` : path;
    const source = readFileSync(
      join(import.meta.dir, '../src/routes', route, '+page.svelte'),
      'utf8'
    );
    if (initialData) expect(source, path).not.toContain('ClientOnly');
  }
});

test('a rendered page asks itself only for what does not come with it', () => {
  const page = new URL('/leitendenbereich/aufgaben', url);
  const open = (): string[] => earlyStaffRequests(page).map((request) => request.url);
  const all = open();
  const [inHtml, later, ...rest] = all;
  const load = {
    answers: { [inHtml]: { data: {}, outdated: false } },
    // Still on its way: it follows in the same response, so the meta tag must not name it either
    late: [{ url: later, staleOk: true, answer: Promise.resolve(undefined) }],
  };
  expect(rest.length).toBeGreaterThan(0);
  expect(renderWith(load, open)).toEqual(rest);
  // Outside of a page being rendered, e.g. for the next request, nothing is left out
  expect(open()).toEqual(all);
  const layout = readFileSync(
    join(import.meta.dir, '../src/routes/leitendenbereich/+layout.svelte'),
    'utf8'
  );
  expect(layout).toContain('earlyRequests = earlyStaffRequests(page.url)');
  // Once another page really opens, the old one no longer waits for its answers
  expect(layout).toMatch(
    /onNavigate\(\(\{ to \}\) =>\s*leaveEarlyAnswers\(to \? openingRequests\(/
  );
});

test('a page keeps what the next one asks for, and a bare one has no frame that asks', () => {
  const needed = (path: string, roles?: string[]): string[] =>
    openingRequests(new URL(path, url), roles).map((request) => request.url);
  const status = '/api/intern/nikolaus/status';
  expect(needed('/leitendenbereich/reisetagebuch/tagebuch?id=3')).toContain(status);
  // The presentation shows neither header nor menu, only the diary itself
  for (const [path, own] of [
    ['reisetagebuch/praesentation', '/api/intern/reisetagebuch/3'],
    ['protokolle/praesentation', '/api/intern/protokoll-editor/3'],
  ])
    expect(needed(`/leitendenbereich/${path}?id=3`)).toEqual([own]);
  // Both mark own entries as soon as they open
  const ich = '/api/intern/ich';
  expect(needed('/leitendenbereich/aktionen/fahrten?id=evt_Sola26')).toContain(ich);
  expect(needed('/leitendenbereich/abrechnung/evt_Sola26')).toContain(ich);
  // What only some teams may see stays needed for them; a page elsewhere needs nothing
  const summen = '/api/intern/kostenstellen/summen';
  expect(needed('/leitendenbereich/kostenstellen', ['team_kasse'])).toContain(summen);
  expect(needed('/leitendenbereich/kostenstellen')).not.toContain(summen);
  expect(needed('/')).toEqual([]);
});
