import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { GetTokenOptions } from '@azure/identity';
import { keepTokens } from '../lib/token-keeper';

const MINUTE = 60_000;
const GRAPH = 'https://graph.microsoft.com/.default';

/** As the Azure library: the same token until five minutes before its end, then a new one. */
function library(lifetime = 60 * MINUTE) {
  const state = { asked: 0, issued: 0, fail: false, options: [] as GetTokenOptions[] };
  const held = new Map<string, { token: string; expiresOnTimestamp: number }>();
  return {
    state,
    credential: {
      async getToken(scopes: string | string[], options: GetTokenOptions = {}) {
        state.asked++;
        state.options.push(options);
        if (state.fail) throw new Error('Entra unavailable');
        const key = `${String(scopes)}|${options.enableCae}`;
        const token = held.get(key);
        if (token && !options.claims && token.expiresOnTimestamp - Date.now() > 5 * MINUTE)
          return token;
        const next = {
          token: `t${++state.issued}`,
          expiresOnTimestamp: Date.now() + lifetime,
        };
        held.set(key, next);
        return next;
      },
    },
  };
}

function clock(t: TestContext): void {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-22T10:00:00Z') });
}
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('requests share one token and never wait for its renewal', async (t) => {
  clock(t);
  const { state, credential } = library();
  const kept = keepTokens(credential, () => assert.fail('no failure expected'));
  const [a, b] = await Promise.all([kept.getToken(GRAPH), kept.getToken([GRAPH])]);
  assert.equal(a?.token, 't1');
  assert.equal(b?.token, 't1');
  assert.equal(state.asked, 1);
  t.mock.timers.tick(55 * MINUTE);
  assert.equal((await kept.getToken(GRAPH))?.token, 't1');
  // The timer renews it before a request finds it expired, and again an hour later
  t.mock.timers.tick(MINUTE);
  await settle();
  assert.equal(state.issued, 2);
  const asked = state.asked;
  assert.equal((await kept.getToken(GRAPH))?.token, 't2');
  assert.equal(state.asked, asked);
  t.mock.timers.tick(56 * MINUTE);
  await settle();
  assert.equal(state.issued, 3);
});

test('a failed renewal is reported once and tried again while the token is still valid', async (t) => {
  clock(t);
  const { state, credential } = library();
  let failures = 0;
  const kept = keepTokens(credential, () => failures++);
  await kept.getToken(GRAPH);
  state.fail = true;
  t.mock.timers.tick(56 * MINUTE);
  await settle();
  t.mock.timers.tick(MINUTE / 2);
  await settle();
  assert.equal(failures, 1);
  assert.equal((await kept.getToken(GRAPH))?.token, 't1');
  // An expired token is never handed out
  t.mock.timers.tick(4 * MINUTE);
  await settle();
  await assert.rejects(kept.getToken(GRAPH), /Entra unavailable/);
  state.fail = false;
  assert.equal((await kept.getToken(GRAPH))?.token, 't2');
});

test('tokens per kind stay apart, and a refused one is replaced', async (t) => {
  clock(t);
  const { state, credential } = library();
  const kept = keepTokens(credential, () => undefined);
  const plain = await kept.getToken(GRAPH);
  const cae = await kept.getToken(GRAPH, { enableCae: true });
  assert.notEqual(plain?.token, cae?.token);
  const claims = '{"access_token":{}}';
  const fresh = await kept.getToken(GRAPH, { enableCae: true, claims });
  assert.equal(state.options.at(-1)?.claims, claims);
  assert.equal((await kept.getToken(GRAPH, { enableCae: true }))?.token, fresh?.token);
  assert.equal((await kept.getToken(GRAPH))?.token, plain?.token);
});

test('a caller that gives up does not end the request of the others', async () => {
  const { state, credential } = library();
  const kept = keepTokens(credential, () => undefined);
  await kept.getToken(GRAPH, { abortSignal: AbortSignal.abort() });
  assert.equal(state.options[0].abortSignal, undefined);
});

test('a request for a token that hangs ends, and the next one asks again', async (t) => {
  clock(t);
  let asked = 0;
  const kept = keepTokens(
    {
      getToken: () =>
        ++asked === 1
          ? new Promise(() => {})
          : Promise.resolve({ token: 'neu', expiresOnTimestamp: Date.now() + 60 * MINUTE }),
    },
    () => undefined
  );
  const waiting = Promise.all([
    assert.rejects(kept.getToken(GRAPH), /in time/),
    assert.rejects(kept.getToken(GRAPH), /in time/),
  ]);
  t.mock.timers.tick(20_000);
  await waiting;
  assert.equal(asked, 1);
  assert.equal((await kept.getToken(GRAPH))?.token, 'neu');
});
