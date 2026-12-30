import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { STALE_HEADER, STALE_OK_HEADER } from '../../api/lib/external-copy-headers';
import type { ClientPrincipal } from '../../api/lib/staff-principal-model';
import { initialAnswer } from '../../web/src/lib/initialAnswers';
import { staffPageRequests } from '../../web/src/lib/staffPageRequests';
import {
  initialRequests,
  loadInitialAnswers,
  renderWith,
  withInitialAnswers,
} from '../src/lib/server/initialAnswers';
import { DETAIL_PAGES, MOVED_PAGES } from '../src/lib/staffPages';

const principal = {
  userId: 'lea',
  userDetails: 'lea',
  userRoles: [],
} as unknown as ClientPrincipal;
const url = new URL('https://example.org/leitendenbereich');

function eventOf(path: string, method = 'GET'): Parameters<typeof initialRequests>[0] {
  const address = new URL(path, url);
  return {
    url: address,
    request: new Request(address, { method }),
    route: { id: path },
  } as unknown as Parameters<typeof initialRequests>[0];
}

test('the HTML waits only for answers in time and leaves the rest to the browser', async () => {
  const requests = staffPageRequests('/leitendenbereich', url);
  const asked: [string, Record<string, string>][] = [];
  let answerLate: () => void = () => {};
  const late = new Promise<Response>((resolve) => {
    answerLate = () => resolve(Response.json({ late: true }));
  });
  const answers = await loadInitialAnswers(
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
  answerLate();
  await new Promise((resolve) => setTimeout(resolve));
  expect(Object.keys(answers)).toHaveLength(3);
});

test('only pages rendered with data ask ahead, and nothing that writes along the way', () => {
  const sources = (path: string, method?: string): string[] =>
    initialRequests(eventOf(path, method), ['team_leitende']).map(({ source }) => source);
  expect(sources('/leitendenbereich/blog')).toContain('blog');
  expect(sources('/leitendenbereich')).not.toContain('essensplanungMeine');
  expect(sources('/leitendenbereich/kostenstellen')).not.toContain('kostenstellen');
  expect(sources('/leitendenbereich/blog', 'HEAD')).toEqual([]);
  expect(sources('/leitendenbereich/anwesenheit')).toEqual([]);
});

test.each(['', ' nonce="nonce123"'])(
  'the data stands before the app and cannot end its element (script attributes %j)',
  (attributes) => {
    const html = `<body><div>Seite<script${attributes}>\n\t\t{\n\t\t\t__sveltekit_1ab = {};</script></div></body>`;
    const data = { text: '</script><script>alert(1)</script> $& $1' };
    const page = withInitialAnswers(html, { '/api/x': { data, outdated: false } });
    const [, json] = /<script type="application\/json" id="phoenix-initial">(.*?)<\/script>/.exec(
      page
    )!;
    expect(JSON.parse(json)['/api/x'].data).toEqual(data);
    expect(page.indexOf('phoenix-initial')).toBeLessThan(page.indexOf('__sveltekit_1ab'));
    expect(page.replace(/<script type="application\/json".*?<\/script>/, '')).toBe(html);
  }
);

test('the answers are visible only inside the render they belong to', async () => {
  const seen = await Promise.all(
    ['a', 'b'].map((name) =>
      renderWith({ '/api/x': { data: name, outdated: false } }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return initialAnswer('/api/x')?.data;
      })
    )
  );
  expect(seen).toEqual(['a', 'b']);
  expect(initialAnswer('/api/x')).toBeUndefined();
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
