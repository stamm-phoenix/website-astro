import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { gate, json, stubFetch } from './fixtures/fetch-stub';
import type { Gate } from './fixtures/fetch-stub';
import {
  abrechnungKey,
  abrechnungStore,
  fetchAbrechnung,
  forgetAbrechnungen,
  kostenstellenStore,
} from '../src/lib/abrechnungStore.svelte';

/**
 * A Kostenstelle CampFlow does not know (any more): the page offers the others. The answer may
 * come late, when an outdated copy (`X-Stale`) shows first and only the new one says so.
 */
const EVENT = 'evt_Sola26';
const URL_ = `/api/intern/abrechnung/${EVENT}`;
const scope = globalThis as unknown as { window?: unknown };
let stub: ReturnType<typeof stubFetch>;
/** Holds the new answer back until the test lets it arrive. */
let newer: Gate;
let gone = true;
let listFails = false;
/** Whether the head of the page has sent the first request, which gets the outdated copy. */
let early = false;

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 3));
const shown = (): (typeof abrechnungStore)[string] => abrechnungStore[abrechnungKey(EVENT)];
const asked = (path: string): number => stub.calls.filter((call) => call.path === path).length;
const lists = (): number => asked('/intern/kostenstellen');
const old = (): Response => {
  const response = json({ event: { id: EVENT }, persons: [], ich: null });
  response.headers.set('x-stale', '1');
  return response;
};
const notFound = (): Response =>
  json({ code: 'KOSTENSTELLE_NOT_FOUND', message: 'Gibt es nicht.' }, 404);

beforeEach(() => {
  scope.window = {};
  forgetAbrechnungen();
  newer = gate();
  gone = true;
  listFails = false;
  early = false;
  kostenstellenStore.data = null;
  stub = stubFetch(async ({ path }) => {
    if (path === '/intern/kostenstellen')
      return listFails ? json({ message: 'nein' }, 502) : json([{ id: 'cun_1', name: 'Lager' }]);
    if (asked('/intern/abrechnung/evt_Sola26') === 1 && !early) return old();
    await newer.promise;
    return gone ? notFound() : json({ event: { id: EVENT }, persons: [], ich: null, neu: true });
  });
});
afterEach(() => {
  stub.restore();
  delete scope.window;
});

for (const start of ['by the page', 'from the head of the HTML'] as const) {
  test(`the list loads once when the new answer has no Kostenstelle, asked ${start}`, async () => {
    early = start !== 'by the page';
    if (early)
      scope.window = {
        phoenixEarly: {
          [URL_]: {
            response: Promise.resolve(old()),
            staleOk: true,
            at: Date.now(),
            controller: new AbortController(),
          },
        },
      };
    await fetchAbrechnung(EVENT);
    // The copy shows at once, and nothing is asked on suspicion
    assert.equal(shown().data?.event.id, EVENT);
    assert.equal(shown().loading, false);
    assert.equal(lists(), 0);
    // Another visit meanwhile takes the copy as well
    await fetchAbrechnung(EVENT);

    const before = asked('/intern/abrechnung/evt_Sola26');
    newer.open();
    await settle();
    assert.equal(shown().errorCode, 'KOSTENSTELLE_NOT_FOUND');
    assert.equal(lists(), 1);
    assert.equal(asked('/intern/abrechnung/evt_Sola26'), before);
    await settle();
    assert.equal(lists(), 1);
    // The next visit neither, although the old data and the error are still there
    await fetchAbrechnung(EVENT);
    await settle();
    assert.equal(lists(), 1);
    assert.equal(asked('/intern/abrechnung/evt_Sola26'), before);
  });
}

test('a new answer with its Kostenstelle needs no list', async () => {
  gone = false;
  await fetchAbrechnung(EVENT);
  newer.open();
  await settle();
  assert.equal((shown().data as unknown as { neu?: boolean }).neu, true);
  assert.equal(shown().errorCode, null);
  assert.equal(lists(), 0);
});

test('an answer without the Kostenstelle at once loads the list once, too', async () => {
  early = true;
  newer.open();
  await fetchAbrechnung(EVENT);
  await settle();
  assert.equal(shown().errorCode, 'KOSTENSTELLE_NOT_FOUND');
  assert.equal(shown().data, null);
  assert.equal(lists(), 1);
});

test('a list that fails is not asked for again by itself', async () => {
  listFails = true;
  await fetchAbrechnung(EVENT);
  newer.open();
  await settle();
  await settle();
  assert.equal(lists(), 1);
  assert.notEqual(kostenstellenStore.error, null);
});
