import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ApiError, SESSION_EXPIRED_MESSAGE, fetchApi, postApi, sendApi } from '../src/lib/api';
import { getLastApiFailure } from '../src/lib/apiRequest';
import { authStore, fetchPrincipal } from '../src/lib/authStore.svelte';
import {
  comesWithPage,
  dropEarlyAnswers,
  earlyRequestScript,
  leaveEarlyAnswers,
  takeEarlyAnswer,
  writesSent,
} from '../src/lib/earlyRequests';
import { awaitLateAnswers, deliverLateAnswer } from '../src/lib/lateAnswers';
import { createResource } from '../src/lib/resource.svelte';
import type { StaffRequest } from '../src/lib/staffPageRequests';
import { gate, json } from './fixtures/fetch-stub';

/** Requests the HTML starts and the first request of the code takes over (`earlyRequests.ts`). */

const realFetch = globalThis.fetch;
const realNow = Date.now;
const scope = globalThis as unknown as {
  window?: unknown;
  document?: unknown;
  location?: unknown;
  phoenixLate?: unknown;
};
const realDocument = scope.document;
let sent: { url: string; init: RequestInit }[] = [];
let answer: (url: string, init: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  sent = [];
  answer = () => json({ n: sent.length });
  scope.window = {};
  scope.location = { hash: '' };
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, init });
    const waiting = answer(url, init);
    return await Promise.race([
      waiting,
      new Promise<never>((_resolve, reject) =>
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError'))
        )
      ),
    ]);
  }) as typeof fetch;
});

afterEach(() => {
  dropEarlyAnswers();
  globalThis.fetch = realFetch;
  Date.now = realNow;
  delete scope.window;
  delete scope.phoenixLate;
  scope.document = realDocument;
  delete scope.location;
});

function request(url: string, more: Partial<StaffRequest> = {}): StaffRequest {
  return { source: 'belege', param: '', url, staleOk: true, withoutHash: false, ...more };
}

/** Runs the script as the browser does while it reads the head. */
function open(...requests: StaffRequest[]): void {
  const element = earlyRequestScript(requests);
  const code = element.slice('<script>'.length, -'</script>'.length);
  assert.ok(code);
  new Function(code)();
}

test('the first load takes the running request over, the next one asks again', async () => {
  open(request('/api/intern/x'));
  assert.equal(sent.length, 1);
  assert.equal(new Headers(sent[0].init.headers).get('x-stale-ok'), '1');
  assert.equal(sent[0].init.redirect, 'manual');
  assert.equal(sent[0].init.cache, 'no-store');

  const resource = createResource<{ n: number }>('/intern/x');
  await resource.load();
  assert.equal(resource.state.data?.n, 1);
  assert.equal(sent.length, 1);
  await resource.load({ force: true });
  assert.equal(resource.state.data?.n, 2);
  assert.equal(sent.length, 2);
});

test('an outdated early answer is followed by the new one', async () => {
  answer = () => {
    const response = json({ n: sent.length });
    if (sent.length === 1) response.headers.set('x-stale', '1');
    return response;
  };
  open(request('/api/intern/x'));
  const resource = createResource<{ n: number }>('/intern/x');
  await resource.load();
  assert.equal(resource.state.data?.n, 1);
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(resource.state.data?.n, 2);
  assert.equal(new Headers(sent[1].init.headers).has('x-stale-ok'), false);
});

test('a request with other headers sends its own', async () => {
  open(request('/api/intern/x'), request('/api/intern/y', { staleOk: false }));
  await fetchApi('/intern/x');
  await fetchApi('/intern/y', undefined, { 'X-Protokoll-Tab': 'abc' });
  assert.equal(sent.length, 4);
  // Both are still there for the request they were meant for
  await fetchApi('/intern/y');
  assert.equal(sent.length, 4);
});

test('no early answer is used after a write, except for the counters of visits', async () => {
  open(request('/api/intern/x', { staleOk: false }), request('/api/intern/y', { staleOk: false }));
  const before = writesSent();
  await sendApi('POST', '/intern/zuletzt', { module: 'x' });
  await postApi('/intern/suche', {}, { saves: false });
  assert.equal(writesSent(), before);
  await fetchApi('/intern/x');
  assert.equal(sent.length, 4);

  await sendApi('PUT', '/intern/pflege/z', {});
  // When it starts and when it ends
  assert.equal(writesSent(), before + 2);
  assert.equal(sent[1].init.signal?.aborted, true);
  await fetchApi('/intern/y');
  assert.equal(sent.length, 6);
});

test('dropped and old answers are not used', async () => {
  open(request('/api/intern/x'), request('/api/intern/y'));
  dropEarlyAnswers();
  assert.equal(takeEarlyAnswer('/api/intern/x', { headers: { 'x-stale-ok': '1' } }), null);
  open(request('/api/intern/x'));
  const now = realNow();
  Date.now = () => now + 60_000;
  assert.equal(takeEarlyAnswer('/api/intern/x', { headers: { 'x-stale-ok': '1' } }), null);
});

test('a lost early request is repeated once like any read', async () => {
  answer = () => {
    if (sent.length === 1) throw new TypeError('Failed to fetch');
    return json({ n: sent.length });
  };
  open(request('/api/intern/x', { staleOk: false }));
  assert.deepEqual(await fetchApi('/intern/x'), { n: 2 });
});

test('an error status and an expired login are reported as for an own request', async () => {
  answer = (url) => {
    if (url.endsWith('x')) return json({ message: 'Kaputt', code: 'X' }, 500);
    const redirect = json(null);
    Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
    return redirect;
  };
  open(request('/api/intern/x', { staleOk: false }), request('/api/intern/y', { staleOk: false }));
  await assert.rejects(
    fetchApi('/intern/x'),
    (error: unknown) => error instanceof ApiError && error.status === 500
  );
  await assert.rejects(
    fetchApi('/intern/y'),
    (error: unknown) =>
      error instanceof ApiError && error.status === 401 && error.message === SESSION_EXPIRED_MESSAGE
  );
  assert.equal(sent.length, 2);
});

test('the caller can abort a request it took over', async () => {
  const never = gate();
  answer = async () => {
    await never.promise;
    return json(null);
  };
  open(request('/api/intern/x', { staleOk: false }));
  const controller = new AbortController();
  const loading = fetchApi('/intern/x', controller.signal);
  controller.abort();
  await assert.rejects(loading, (error: unknown) => !(error instanceof ApiError));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].init.signal?.aborted, true);
});

test('the login is taken over too', async () => {
  answer = () => json({ clientPrincipal: { userId: '1', userDetails: 'a@b.c', userRoles: [] } });
  open(request('/.auth/me', { staleOk: false }));
  assert.equal(sent[0].init.redirect, 'follow');
  await fetchPrincipal();
  assert.equal(authStore.principal?.userId, '1');
  assert.equal(sent.length, 1);
});

test('the script leaves out what a fragment changes, and an ID cannot end it', () => {
  scope.location = { hash: '#pfad=2026' };
  open(request('/api/intern/fotos', { withoutHash: true }), request('/api/intern/x'));
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['/api/intern/x']
  );
  for (const id of ['</script><script>alert(1)', '</SCRIPT ><SCRIPT>alert(1)', '<!--<script>']) {
    const script = earlyRequestScript([request(`/api/x?id=${id}`)]);
    // No tag or comment can start between the tags of the element itself
    assert.equal(script.slice('<script>'.length, -'</script>'.length).includes('<'), false);
  }
  assert.equal(earlyRequestScript([]), '');
});

/** Runs the scripts of a page whose answers follow; returns what the end of the HTML does. */
function openLate(...urls: string[]): () => void {
  let end: () => void = () => {};
  scope.document = {
    getElementById: () => null,
    addEventListener: (_: string, then: () => void) => (end = then),
  };
  new Function(awaitLateAnswers(urls.map((url) => ({ url, staleOk: true }))))();
  scope.phoenixLate = (scope.window as Window).phoenixLate;
  return () => end();
}
const deliver = (url: string, data?: unknown): void =>
  new Function(deliverLateAnswer(url, data === undefined ? data : { data, outdated: false }))();

test('a page waits for the answer that follows the HTML instead of asking again', async () => {
  const end = openLate('/api/intern/x');
  assert.ok(comesWithPage('/api/intern/x'));
  const resource = createResource<{ n: string }>('/intern/x');
  const loading = resource.load();
  assert.equal(resource.state.loading, true);
  deliver('/api/intern/x', { n: '</script>' });
  end();
  await loading;
  assert.equal(resource.state.data?.n, '</script>');
  assert.equal(sent.length, 0);
});

test('the page asks itself when an answer failed or the connection ended', async () => {
  const end = openLate('/api/intern/a', '/api/intern/b', '/api/intern/c');
  const [a, b] = ['a', 'b'].map((name) => createResource(`/intern/${name}`).load());
  deliver('/api/intern/a');
  await a;
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['/api/intern/a']
  );
  assert.equal(new Headers(sent[0].init.headers).get('x-stale-ok'), '1');
  // The page is still open: it asks for what it took over, and only for that
  dropEarlyAnswers();
  end();
  await b;
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['/api/intern/a', '/api/intern/b']
  );
});

for (const [name, fallback] of [
  ['the server says it failed', () => deliver('/api/intern/b')],
  ['the HTML ends without it', () => {}],
] as const) {
  test(`a page that was left never asks again, although ${name}`, async () => {
    const failure = getLastApiFailure();
    const end = openLate('/api/intern/a', '/api/intern/b', '/api/intern/c');
    const [stays, left] = ['a', 'b'].map((of) => createResource<{ n: string }>(`/intern/${of}`));
    const loads = [stays.load(), left.load()];
    // `c` was never taken; the next page asks for `a` too and joins the running load
    dropEarlyAnswers();
    leaveEarlyAnswers([request('/api/intern/a')]);
    const joined = stays.load({ visit: true });
    fallback();
    end();
    await Promise.all([...loads, joined]);
    assert.deepEqual(
      sent.map(({ url }) => url),
      ['/api/intern/a']
    );
    assert.equal(stays.state.loading, false);
    // Not an error: nobody waits for it, and the next visit asks as usual
    assert.equal(left.state.loading, false);
    assert.equal(left.state.error, null);
    assert.equal(getLastApiFailure(), failure);
    await left.load({ visit: true });
    assert.equal(sent.at(-1)?.url, '/api/intern/b');
    assert.equal(sent.length, 2);
  });
}

test('an answer that arrived before the page was left stays', async () => {
  const end = openLate('/api/intern/a');
  const resource = createResource<{ n: string }>('/intern/a');
  const loading = resource.load();
  deliver('/api/intern/a', { n: 'da' });
  leaveEarlyAnswers([]);
  end();
  await loading;
  assert.equal(resource.state.data?.n, 'da');
  assert.equal(sent.length, 0);
});

test('a page that joins a load ended with the page before gets an answer of its own', async () => {
  const end = openLate('/api/intern/a');
  const resource = createResource<{ n: number }>('/intern/a');
  const first = resource.load();
  leaveEarlyAnswers([]);
  // At once, before the end has reached the store
  await resource.load({ visit: true });
  end();
  await first;
  assert.equal(resource.state.data?.n, 1);
  assert.equal(resource.state.loading, false);
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['/api/intern/a']
  );
});
