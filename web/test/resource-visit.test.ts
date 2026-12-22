import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sendApi } from '../src/lib/api';
import { createResource } from '../src/lib/resource.svelte';
import { gate, json, stubFetch } from './fixtures/fetch-stub';

/** Opening a page again (`visit`) and loading its data before it opens (`prefetch`). */

interface N {
  n: number;
}
const realNow = Date.now;
let stub: ReturnType<typeof stubFetch> | null = null;
afterEach(() => {
  stub?.restore();
  Date.now = realNow;
});

const counting = (): ReturnType<typeof stubFetch> =>
  stubFetch((call) =>
    json({ n: stub!.calls.filter(({ path }) => path === call.path).indexOf(call) + 1 })
  );

test('a visit keeps the data shown while it asks again, and joins a running request', async () => {
  stub = counting();
  const resource = createResource<N>('/x');
  await resource.load();
  const first = resource.load({ visit: true });
  const second = resource.load({ visit: true });
  assert.equal(resource.state.data?.n, 1);
  await Promise.all([first, second]);
  assert.equal(resource.state.data?.n, 2);
  assert.equal(stub.calls.length, 2);
});

test('an answer loaded ahead counts for one visit', async () => {
  stub = counting();
  const resource = createResource<N>('/x');
  await resource.prefetch();
  await resource.prefetch();
  assert.equal(resource.state.data?.n, 1);
  assert.equal(resource.state.loading, false);
  await resource.load({ visit: true });
  assert.equal(stub.calls.length, 1);
  await resource.load({ visit: true });
  assert.equal(stub.calls.length, 2);
});

test('a page that opens meanwhile joins the request loaded ahead and shows it as loading', async () => {
  const offen = gate();
  stub = stubFetch(async () => {
    await offen.promise;
    return json({ n: 1 });
  });
  const resource = createResource<N>('/x', { idle: true });
  const ahead = resource.prefetch();
  assert.equal(resource.state.loading, false);
  const load = resource.load({ visit: true });
  assert.equal(resource.state.loading, true);
  offen.open();
  await Promise.all([ahead, load]);
  assert.equal(resource.state.loading, false);
  assert.equal(resource.state.data?.n, 1);
  assert.equal(stub.calls.length, 1);
});

test('after a write or some time, the answer loaded ahead no longer counts', async () => {
  stub = counting();
  const written = createResource<N>('/x');
  await written.prefetch();
  await sendApi('POST', '/y', {});
  await written.load();
  assert.equal(written.state.data?.n, 2);

  const old = createResource<N>('/z');
  await old.prefetch();
  const now = realNow();
  Date.now = () => now + 60_000;
  await old.load();
  assert.equal(old.state.data?.n, 2);
});

test('a request loaded ahead before a write is not joined after it', async () => {
  const alt = gate();
  stub = stubFetch(async (call) => {
    if (call.method === 'POST') return json({});
    if (stub!.calls.length > 1) return json({ n: 2 });
    await alt.promise;
    return json({ n: 1 });
  });
  const resource = createResource<N>('/x');
  void resource.prefetch();
  await sendApi('POST', '/y', {});
  const load = resource.load();
  assert.equal(stub.calls[0].signal?.aborted, true);
  alt.open();
  await load;
  assert.equal(resource.state.data?.n, 2);
});

test('loading ahead neither replaces a running request nor reports a failure', async () => {
  const offen = gate();
  stub = stubFetch(async (call) => {
    if (call.path === '/x/2') return json({}, 500);
    await offen.promise;
    return json({ n: 1 });
  });
  const resource = createResource<N, number>((id) => `/x/${id}`);
  const load = resource.load({ param: 1 });
  void resource.prefetch(2);
  assert.equal(stub.calls.length, 1);
  offen.open();
  await load;
  await resource.prefetch(2);
  assert.equal(stub.calls.length, 2);
  assert.equal(resource.state.error, null);
  assert.equal(resource.state.data?.n, 1);
  // The page that opens asks itself and reports it
  await resource.load({ param: 2, visit: true });
  assert.notEqual(resource.state.error, null);
});

test('data read ahead while a save is running does not count after it', async () => {
  let saved = 1;
  const commit = gate();
  stub = stubFetch(async (call) => {
    if (call.method !== 'POST') return json({ n: saved });
    await commit.promise;
    saved = 2;
    return json({});
  });
  const resource = createResource<N>('/x');
  const save = sendApi('POST', '/y', {});
  await resource.prefetch();
  commit.open();
  await save;
  await resource.load({ visit: true });
  assert.equal(resource.state.data?.n, 2);
});

test('a page that opens after a save does not join its own read from before', async () => {
  const slow = gate();
  let saved = 1;
  stub = stubFetch(async (call) => {
    if (call.method === 'POST') {
      saved = 2;
      return json({});
    }
    const n = saved;
    if (n === 1) await slow.promise;
    return json({ n });
  });
  const resource = createResource<N>('/x');
  const first = resource.load({ visit: true });
  await sendApi('POST', '/y', {});
  const again = resource.load({ visit: true });
  slow.open();
  await Promise.all([first, again]);
  assert.equal(resource.state.data?.n, 2);
});

test('a change shown while the new answer is on its way keeps, and the next load asks again', async () => {
  const late = gate();
  stub = stubFetch(async () => {
    const n = stub!.calls.length;
    if (n === 1) {
      const response = json({ n });
      response.headers.set('x-stale', '1');
      return response;
    }
    if (n === 2) await late.promise;
    return json({ n });
  });
  const resource = createResource<N>('/x');
  await resource.load();
  resource.set({ n: 10 });
  late.open();
  assert.equal(resource.state.data?.n, 10);
  await resource.load();
  assert.equal(resource.state.data?.n, 3);
});

test('data loaded ahead clears the error of an earlier load, a failure ahead keeps it', async () => {
  let up = false;
  stub = stubFetch(() => (up ? json({ n: 1 }) : json({ code: 'AUS', message: 'Aus.' }, 502)));
  const resource = createResource<N>('/x');
  await resource.load();
  await resource.prefetch();
  assert.equal(resource.state.errorCode, 'AUS');
  up = true;
  await resource.prefetch();
  await resource.load({ visit: true });
  assert.equal(resource.state.data?.n, 1);
  assert.equal(resource.state.error, null);
  assert.equal(resource.state.errorCode, null);
});
