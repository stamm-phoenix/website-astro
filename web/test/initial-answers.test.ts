import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, test } from 'node:test';
import { fetchApi, sendApi } from '../src/lib/api';
import { authStore, fetchPrincipal } from '../src/lib/authStore.svelte';
import { dropEarlyAnswers, earlyRequestScript } from '../src/lib/earlyRequests';
import { INITIAL_ANSWERS_ID, provideInitialAnswers } from '../src/lib/initialAnswers';
import type { InitialAnswers } from '../src/lib/initialAnswers';
import { createResource } from '../src/lib/resource.svelte';
import { createResourceMap } from '../src/lib/resourceMap.svelte';
import { favoritesStore, loadFavorites } from '../src/lib/staffFavoritesStore.svelte';
import { json, stubFetch } from './fixtures/fetch-stub';

/** Answers that come with the HTML (`initialAnswers.ts`), on the server and in the browser. */

const scope = globalThis as unknown as { window?: unknown; document?: unknown };
const realDocument = scope.document;
const realNow = performance.now.bind(performance);
const rendering = new AsyncLocalStorage<InitialAnswers>();
let stub: ReturnType<typeof stubFetch>;

beforeEach(() => {
  stub = stubFetch(async ({ path }) => json({ path, n: stub.calls.length }));
  provideInitialAnswers(() => rendering.getStore());
});
afterEach(() => {
  stub.restore();
  delete scope.window;
  scope.document = realDocument;
  performance.now = realNow;
  provideInitialAnswers(() => undefined);
});

/** The page the browser opened: its answers are read once, so only one test opens one. */
function openPage(answers: InitialAnswers): void {
  const textContent = JSON.stringify(answers);
  scope.window = {};
  scope.document = {
    getElementById: (id: string) => (id === INITIAL_ANSWERS_ID ? { textContent } : null),
  };
  // Just opened, also late in a long test run
  performance.now = () => 1000;
}

const asPerson = (name: string): InitialAnswers => ({
  '/.auth/me': {
    data: { clientPrincipal: { userDetails: name, userRoles: [name] } },
    outdated: false,
  },
  '/api/intern/favoriten': { data: { modules: [`/leitendenbereich/${name}`] }, outdated: false },
  '/api/intern/x': { data: { name }, outdated: false },
});

test('two requests rendered at once each see only their own data, and none stays', async () => {
  const resource = createResource<{ name: string }, void, { name: string }>('/intern/x', {
    transform: (answer) => ({ name: answer.name.toUpperCase() }),
  });
  const render = (name: string): Promise<unknown[]> =>
    rendering.run(asPerson(name), async () => {
      const seen = [];
      for (let i = 0; i < 3; i++) {
        seen.push([
          resource.state.data?.name,
          resource.state.loading,
          authStore.principal?.userDetails,
          favoritesStore.modules.join(),
          favoritesStore.loaded,
        ]);
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      return seen;
    });
  const spread = rendering.run(asPerson('blog'), () => ({ ...resource.state }));
  assert.equal(spread.data?.name, 'BLOG');
  const [a, b] = await Promise.all([render('aufgaben'), render('blog')]);
  const expected = (name: string): unknown[] =>
    Array(3).fill([name.toUpperCase(), false, name, `/leitendenbereich/${name}`, true]);
  assert.deepEqual(a, expected('aufgaben'));
  assert.deepEqual(b, expected('blog'));

  assert.equal(resource.state.data, null);
  assert.equal(resource.state.loading, true);
  assert.equal(authStore.principal, null);
  assert.deepEqual(favoritesStore.modules, []);
});

test('a store for one entry shows the entry of the request, and only that', async () => {
  const eintrag = createResource<{ name: string }, number>((id) => `/intern/eintrag/${id}`, {
    idle: true,
    initialUrl: /^\/api\/intern\/eintrag\/\d+$/,
  });
  const eintraege = createResourceMap<{ name: string }>((id) => `/intern/eintrag/${id}`, {
    initialUrl: /^\/api\/intern\/eintrag\/([^/]+)$/,
  });
  const render = (id: number): Promise<unknown[]> =>
    rendering.run(
      {
        [`/api/intern/eintrag/${id}`]: { data: { name: `Nr. ${id}` }, outdated: false },
        [`/api/intern/eintrag/${id}/mehr`]: { data: { name: 'falsch' }, outdated: false },
      },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        const namen = Object.entries(eintraege.state).map(([key, { data }]) => [key, data?.name]);
        return [eintrag.state.data?.name, namen];
      }
    );
  assert.deepEqual(await Promise.all([render(1), render(2)]), [
    ['Nr. 1', [['1', 'Nr. 1']]],
    ['Nr. 2', [['2', 'Nr. 2']]],
  ]);
  assert.equal(eintrag.state.data, null);
  assert.deepEqual(Object.keys(eintraege.state), []);
});

test('rendering neither loads nor writes, whatever a component calls', async () => {
  const resource = createResource<{ name: string }>('/intern/x');
  await rendering.run({}, async () => {
    await resource.load({ force: true });
    await fetchPrincipal();
    void fetchApi('/intern/x').then(() => assert.fail('no answer on the server'));
    void loadFavorites([]);
    authStore.error = true;
    favoritesStore.modules = ['/fremd'];
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  assert.equal(stub.calls.length, 0);
  assert.equal(authStore.error, false);
  assert.equal(favoritesStore.loading, false);
  assert.deepEqual(favoritesStore.modules, []);
});

test('the browser starts with the answers and asks only for the rest', async () => {
  openPage({
    '/api/intern/neu': { data: { path: 'html' }, outdated: false },
    '/api/intern/alt': { data: { path: 'html' }, outdated: true },
    '/api/intern/eintrag/7': { data: { path: 'html' }, outdated: false },
    '/api/intern/roh': { data: { path: 'html' }, outdated: false },
  });
  const script = earlyRequestScript(
    ['/api/intern/neu', '/api/intern/fehlt'].map((url) => ({
      source: 'belege' as const,
      param: '',
      url,
      staleOk: true,
      withoutHash: false,
    }))
  );
  assert.ok(!script.includes('/api/intern/neu'));
  assert.ok(script.includes('/api/intern/fehlt'));

  const neu = createResource<{ path: string }>('/intern/neu');
  assert.equal(neu.state.data?.path, 'html');
  assert.equal(neu.state.loading, false);
  await neu.load({ visit: true });
  assert.equal(stub.calls.length, 0);
  // „Neu laden“ right after opening is a request of its own
  await neu.load({ force: true });
  assert.equal(neu.state.data?.path, '/intern/neu');
  assert.equal(stub.calls.length, 1);

  // An outdated copy shows at once and is replaced by the current answer
  const alt = createResource<{ path: string }>('/intern/alt');
  assert.equal(alt.state.data?.path, 'html');
  await alt.load();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(alt.state.data?.path, '/intern/alt');
  assert.equal(stub.calls.length, 2);

  // One entry of many: only its own ID counts as loaded
  const eintraege = createResourceMap<{ path: string }>((id) => `/intern/eintrag/${id}`, {
    initialUrl: /^\/api\/intern\/eintrag\/([^/]+)$/,
  });
  assert.equal(eintraege.state['7'].data?.path, 'html');
  await eintraege.load('7', { visit: true });
  assert.equal(stub.calls.length, 2);
  await eintraege.load('8');
  assert.equal(eintraege.state['8'].data?.path, '/intern/eintrag/8');
  assert.equal(stub.calls.length, 3);

  // Code without a resource takes the answer once
  assert.deepEqual(await fetchApi('/intern/roh'), { path: 'html' });
  assert.equal(((await fetchApi('/intern/roh')) as { path: string }).path, '/intern/roh');

  // After a write the HTML shows an old state
  await sendApi('POST', '/intern/etwas', {});
  assert.equal(createResource('/intern/neu').state.data, null);
  dropEarlyAnswers();
});
