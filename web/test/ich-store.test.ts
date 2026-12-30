import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { gate, json, stubFetch } from './fixtures/fetch-stub';
import type { Gate } from './fixtures/fetch-stub';
import type { StaffRequest } from '../src/lib/staffPageRequests';

/** Who „(ich)“ is while pages change and the answer is still on its way (`ichStore.svelte.ts`). */

const scope = globalThis as unknown as { window?: unknown; document?: unknown };
const realDocument = scope.document;
const page = new EventTarget();
// The store listens to page changes from its import on
scope.document = Object.assign(page, { getElementById: () => null });
const { ichStore, ladeIch, reloadIch } = await import('../src/lib/ichStore.svelte');
const { authStore } = await import('../src/lib/authStore.svelte');
const { leaveEarlyAnswers } = await import('../src/lib/earlyRequests');
const { awaitLateAnswers, deliverLateAnswer } = await import('../src/lib/lateAnswers');

const ICH = '/api/intern/ich';
const wanted = { url: ICH } as StaffRequest;
let answers: Gate<Response>[] = [];
let stub: ReturnType<typeof stubFetch>;
const asked = (): number => stub.calls.filter(({ path }) => path === '/intern/ich').length;
const shown = (): string | undefined => ichStore.ich?.login;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));
const login = (userId: string): void => {
  authStore.principal = { userId, userDetails: userId } as typeof authStore.principal;
};
const answer = (at: number, name: string): void =>
  answers[at].open(json({ login: name, campflow: null }));

/** Another page opens, which asks for `needed`; the old one may still answer a last question. */
function change(needed: StaffRequest[], lastQuestion = false): void {
  page.dispatchEvent(new Event('astro:before-preparation'));
  if (lastQuestion) ladeIch();
  leaveEarlyAnswers(needed);
}

beforeEach(() => {
  scope.window = {};
  scope.document = page;
  answers = [];
  stub = stubFetch(({ path }) => {
    assert.equal(path, '/intern/ich');
    answers.push(gate<Response>());
    return answers.at(-1)!.promise;
  });
  login('lea');
  ichStore.ich = null;
  page.dispatchEvent(new Event('astro:before-preparation'));
});
afterEach(async () => {
  for (const { open } of answers) open(json({ login: 'rest', campflow: null }));
  await settle();
  stub.restore();
  delete scope.window;
  delete (globalThis as { phoenixLate?: unknown }).phoenixLate;
  scope.document = realDocument;
});

/** The answer follows the HTML; returns what hands it over and what the end of the HTML does. */
function late(): { deliver: (name?: string) => void; end: () => void } {
  let end: () => void = () => {};
  Object.assign(page, {
    addEventListener: (_: string, then: () => void) => (end = then),
  });
  new Function(awaitLateAnswers([{ url: ICH, staleOk: false }]))();
  delete (page as { addEventListener?: unknown }).addEventListener;
  (globalThis as { phoenixLate?: unknown }).phoenixLate = (scope.window as Window).phoenixLate;
  return {
    deliver: (name) =>
      new Function(
        deliverLateAnswer(
          ICH,
          name ? { data: { login: name, campflow: null }, outdated: false } : undefined
        )
      )(),
    end: () => end(),
  };
}

test('the next page takes the running answer over instead of asking again', async () => {
  const { deliver, end } = late();
  ladeIch();
  await settle();
  change([wanted]);
  ladeIch();
  await settle();
  assert.equal(asked(), 0);
  deliver('lea');
  end();
  await settle();
  assert.equal(shown(), 'lea');
  assert.equal(asked(), 0);
});

test('a request of its own is shared the same way, and a later page asks anew', async () => {
  ladeIch();
  await settle();
  change([wanted]);
  ladeIch();
  await settle();
  assert.equal(asked(), 1);
  answer(0, 'lea');
  await settle();
  assert.equal(shown(), 'lea');
  change([wanted]);
  ladeIch();
  await settle();
  assert.equal(asked(), 2);
});

test('a page that does not need it ends the waiting, unless it asks after all', async () => {
  let { end } = late();
  ladeIch();
  await settle();
  // A last question of the page that is left is no reason to ask
  change([], true);
  end();
  await settle();
  assert.equal(asked(), 0);
  ladeIch();
  await settle();
  assert.equal(asked(), 1);
  answer(0, 'lea');
  await settle();

  page.dispatchEvent(new Event('astro:before-preparation'));
  ({ end } = late());
  ladeIch();
  await settle();
  // The new page asks at once, before the end of the old request has arrived anywhere
  change([]);
  ladeIch();
  end();
  await settle();
  assert.equal(asked(), 2);
  answer(1, 'neu');
  await settle();
  assert.equal(shown(), 'neu');
});

test('an explicit reload replaces the running request', async () => {
  ladeIch();
  await settle();
  reloadIch();
  await settle();
  assert.equal(asked(), 2);
  assert.equal(stub.calls[0].signal?.aborted, true);
  answer(1, 'verknüpft');
  await settle();
  answer(0, 'alt');
  await settle();
  assert.equal(shown(), 'verknüpft');
});

test('another account neither joins the request nor sees its answer', async () => {
  ladeIch();
  await settle();
  login('kim');
  change([wanted]);
  ladeIch();
  await settle();
  assert.equal(asked(), 2);
  answer(0, 'lea');
  await settle();
  assert.equal(shown(), undefined);
  answer(1, 'kim');
  await settle();
  assert.equal(shown(), 'kim');

  // The account changes while the page stays: the answer of the old one is dropped too
  reloadIch();
  await settle();
  login('lea');
  answer(2, 'kim');
  await settle();
  assert.equal(asked(), 4);
  answer(3, 'lea');
  await settle();
  assert.equal(shown(), 'lea');
});
