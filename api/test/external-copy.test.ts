import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, type HttpResponseInit } from '@azure/functions';
import { createExternalCopies, createExternalCopy, withStaleCopies } from '../lib/external-copy';
import { STALE_HEADER, STALE_OK_HEADER } from '../lib/external-copy-headers';

const MINUTE = 60_000;
const OPTIONS = { freshMs: MINUTE, keepMs: 10 * MINUTE };

function clock(t: TestContext): void {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-22T10:00:00Z') });
}

/** A service that answers 1, 2, 3, …; `hold` keeps back the answers until `release`. */
function service() {
  const state = { calls: 0, fail: false, hold: false, release: () => {} };
  const load = async (): Promise<number> => {
    const n = ++state.calls;
    const { fail } = state;
    if (state.hold) await new Promise<void>((resolve) => (state.release = resolve));
    if (fail) throw new Error('down');
    return n;
  };
  return { state, load };
}

/** Reads the copy like a request; the page can handle outdated answers unless `strict`. */
async function ask(
  read: () => Promise<unknown>,
  { strict = false, method = 'GET', query = '' } = {}
): Promise<{ value: unknown; outdated: boolean }> {
  const response = await withStaleCopies<HttpResponseInit>(
    new HttpRequest({
      method,
      url: `https://example.test/api/intern/x${query}`,
      headers: strict ? {} : { [STALE_OK_HEADER]: '1' },
    }),
    async () => ({ status: 200, jsonBody: await read() })
  );
  return {
    value: response.jsonBody,
    outdated: new Headers(response.headers).get(STALE_HEADER) === '1',
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('requests share a running read and its answer while it is fresh', async () => {
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  assert.deepEqual(await Promise.all([copy.read(), copy.read()]), [1, 1]);
  assert.equal(await copy.read(), 1);
  assert.equal(state.calls, 1);
});

test('a page that can handle it gets the outdated answer at once, then the new one', async (t) => {
  clock(t);
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(2 * MINUTE);
  state.hold = true;
  assert.deepEqual(await ask(copy.read), { value: 1, outdated: true });
  const strict = ask(copy.read, { strict: true });
  state.release();
  assert.deepEqual(await strict, { value: 2, outdated: false });
  assert.deepEqual(await ask(copy.read), { value: 2, outdated: false });
  assert.equal(state.calls, 2);
});

test('writes, jobs and other pages never get an outdated answer', async (t) => {
  clock(t);
  const { load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(2 * MINUTE);
  assert.deepEqual(await ask(copy.read, { method: 'POST' }), { value: 2, outdated: false });
  t.mock.timers.tick(2 * MINUTE);
  assert.equal(await copy.read(), 3);
});

test('a copy built from another one never contains its outdated answer', async (t) => {
  clock(t);
  const inner = service();
  const innerCopy = createExternalCopy(inner.load, OPTIONS);
  const outer = createExternalCopy(async () => `aus ${await innerCopy.read()}`, OPTIONS);
  await outer.read();
  t.mock.timers.tick(2 * MINUTE);
  assert.deepEqual(await ask(outer.read), { value: 'aus 1', outdated: true });
  assert.equal(await outer.read(), 'aus 2');
});

test('the copy leaves memory after its time without another request', async (t) => {
  clock(t);
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(10 * MINUTE);
  assert.equal(copy.held(), false);
  assert.deepEqual(await ask(copy.read), { value: 2, outdated: false });
  assert.equal(state.calls, 2);
});

test('a service that is down is not asked again by every page, only by those that wait', async (t) => {
  clock(t);
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(2 * MINUTE);
  state.fail = true;
  assert.deepEqual(await ask(copy.read), { value: 1, outdated: true });
  await settle();
  // The page would only wait for the next failure, so it is not told to ask again
  assert.deepEqual(await ask(copy.read), { value: 1, outdated: false });
  assert.equal(state.calls, 2);
  await assert.rejects(copy.read(), /down/);
});

test('a refresh never contains the outdated answer of another copy', async (t) => {
  clock(t);
  const { load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(2 * MINUTE);
  assert.deepEqual(await ask(copy.read, { query: '?refresh=true' }), { value: 2, outdated: false });
});

test('an outdated list never decides that something is missing', async (t) => {
  clock(t);
  const { load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  await copy.read();
  t.mock.timers.tick(2 * MINUTE);
  const response = await withStaleCopies<HttpResponseInit>(
    new HttpRequest({
      method: 'GET',
      url: 'https://example.test/api/intern/x',
      headers: { [STALE_OK_HEADER]: '1' },
    }),
    async () => ({ status: (await copy.read()) === 1 ? 404 : 200 })
  );
  assert.deepEqual(response, { status: 200 });
});

test('a copy that makes room for a new key leaves memory', async () => {
  const copies = createExternalCopies(async (key: string) => key, { ...OPTIONS, maxKeys: 1 });
  const first = copies.of('a');
  await first.read();
  await copies.of('b').read();
  assert.equal(first.held(), false);
});

test('an answer asked for before `forget` is not kept', async () => {
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  state.hold = true;
  const before = copy.read();
  copy.forget();
  state.release();
  assert.equal(await before, 1);
  assert.equal(copy.held(), false);
  state.hold = false;
  assert.equal(await copy.read(), 2);
});

test('`refresh` replaces a running read and its answer is kept', async () => {
  const { state, load } = service();
  const copy = createExternalCopy(load, OPTIONS);
  state.hold = true;
  const old = copy.read();
  const { release } = state;
  assert.equal(await copy.refresh(async () => 99), 99);
  release();
  await old;
  assert.equal(await copy.read(), 99);
});

test('copies per key do not mix and make room for new keys', async () => {
  const calls: string[] = [];
  const copies = createExternalCopies(
    async (key: string) => {
      calls.push(key);
      return key;
    },
    { ...OPTIONS, maxKeys: 2 }
  );
  assert.equal(await copies.of('a').read(), 'a');
  assert.equal(await copies.of('b').read(), 'b');
  await copies.of('a').read();
  await copies.of('c').read();
  await copies.of('a').read();
  await copies.of('b').read();
  assert.deepEqual(calls, ['a', 'b', 'c', 'b']);
});
