import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { gate, json, stubFetch } from './fixtures/fetch-stub';
import type { Gate } from './fixtures/fetch-stub';
import type { StaffRequest } from '../src/lib/staffPageRequests';

/**
 * Another account after a new login in another tab: this tab keeps its login, but the server
 * answers for the new one. Entries the server matched for the old one are no longer marked.
 */
const scope = globalThis as unknown as { window?: unknown; document?: unknown };
const realDocument = scope.document;
scope.document = Object.assign(new EventTarget(), { getElementById: () => null });
scope.window = {};
const { authStore } = await import('../src/lib/authStore.svelte');
const {
  abrechnungKey,
  abrechnungStore,
  fetchAbrechnung,
  forgetAbrechnungen,
  halteAbrechnungAktuell,
  kostenstellenStore,
} = await import('../src/lib/abrechnungStore.svelte');
const { campflowDetailStore, fetchCampflowEvent, forgetCampflowEvents, halteAktionAktuell } =
  await import('../src/lib/campflowStore.svelte');
const { leaveEarlyAnswers } = await import('../src/lib/earlyRequests');
const { eigeneVon, isIch, isIchCampflow, ladeIch } = await import('../src/lib/ichStore.svelte');

const EVENT = 'evt_Sola26';
const lea = { id: 'reg_lea', name: { first_name: 'Lea', last_name: 'Muster' } };
const kim = { id: 'reg_kim', name: { first_name: 'Kim', last_name: 'Muster' } };
/** The same name as Kim, but registered with another address. */
const namesake = { ...kim, id: 'reg_andere' };
type Person = Parameters<typeof isIchCampflow>[0];

/** Whom the cookie of the browser belongs to. */
let cookie: 'lea' | 'kim' = 'lea';
/** Requests held back, by whether they ask who one is or for the data; each opens in its turn. */
let held: { ich: Gate[]; data: Gate[] } | null = null;
let fails = false;
/** How many of the next answers with data are an old copy, which the page replaces at once. */
let outdated = 0;
/** The address of an Abrechnung whose Kostenstelle CampFlow does not know (any more). */
let missing = '';
let stub: ReturnType<typeof stubFetch>;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));
const nextPage = (): void => leaveEarlyAnswers([] as StaffRequest[]);

beforeEach(async () => {
  cookie = 'lea';
  held = null;
  fails = false;
  outdated = 0;
  missing = '';
  scope.window = {};
  forgetCampflowEvents();
  forgetAbrechnungen();
  authStore.principal = {
    userId: 'lea',
    userDetails: 'Lea@example.org',
    claims: [{ typ: 'name', val: 'Lea Muster' }],
  } as unknown as typeof authStore.principal;
  stub = stubFetch(async ({ path }) => {
    // The server knows the cookie the request was sent with, however late it answers
    const login = cookie;
    const failed = fails;
    const old = path !== '/intern/ich' && outdated > 0 && outdated-- > 0;
    if (held) {
      const turn = gate();
      held[path === '/intern/ich' ? 'ich' : 'data'].push(turn);
      await turn.promise;
    }
    if (path === '/intern/ich')
      return json({
        login: `${login}@example.org`,
        campflow: { id: `per_${login}`, firstName: login, lastName: 'Muster' },
      });
    if (path === '/intern/kostenstellen') return json([{ id: 'cun_1', name: 'Lager' }]);
    if (path === missing)
      return json({ code: 'KOSTENSTELLE_NOT_FOUND', message: 'Unbekannt' }, 404);
    if (failed) return json({ code: 'X', message: 'CampFlow fehlt' }, 502);
    const response = json({
      event: { id: EVENT },
      persons: [lea, kim, namesake],
      ich: [`reg_${login}`],
      login: `${login}@example.org`,
    });
    if (old) response.headers.set('x-stale', '1');
    return response;
  });
  // Lea is known from an earlier page
  nextPage();
  ladeIch();
  await settle();
});
afterEach(() => {
  stub.restore();
  delete scope.window;
  scope.document = realDocument;
});

const sources = {
  'Aktion und Fahrten': {
    keep: () => halteAktionAktuell(EVENT),
    load: () => fetchCampflowEvent(EVENT),
    reload: () => fetchCampflowEvent(EVENT, { force: true }),
    state: () => campflowDetailStore,
    answer: () => campflowDetailStore.data[EVENT],
  },
  Abrechnung: {
    keep: () => halteAbrechnungAktuell(EVENT),
    load: () => fetchAbrechnung(EVENT),
    reload: () => fetchAbrechnung(EVENT, '', { force: true }),
    state: () => abrechnungStore[abrechnungKey(EVENT)],
    answer: () => abrechnungStore[abrechnungKey(EVENT)]?.data,
  },
};

for (const [name, { keep, load, reload, state, answer }] of Object.entries(sources)) {
  const marked = (): string[] =>
    [lea, kim, namesake]
      .filter((person) => isIchCampflow(person as unknown as Person, eigeneVon(answer())))
      .map(({ id }) => id);
  const asked = (of: 'ich' | 'data'): number =>
    stub.calls.filter(({ path }) => (path === '/intern/ich') === (of === 'ich')).length;
  /** The page opens, as its component does on mount; returns how it closes. */
  const open = (): (() => void) => {
    nextPage();
    const stop = keep();
    void load();
    ladeIch();
    return stop;
  };

  test(`${name}: kept data of the old account is loaded again once the new one is known`, async () => {
    open()();
    await settle();
    assert.deepEqual(marked(), ['reg_lea']);
    assert.deepEqual([asked('ich'), asked('data')], [2, 1]);

    // „Neu anmelden“ in another tab as Kim, then the same page again: the kept data shows first
    cookie = 'kim';
    held = { ich: [], data: [] };
    const close = open();
    await settle();
    assert.equal(asked('data'), 1);
    held.ich[0].open();
    await settle();
    // Neither Lea nor two people called Kim, also not by the name of the login of this tab
    assert.deepEqual(marked(), []);
    assert.equal(isIch({ name: 'Lea Muster' }), false);
    assert.equal(asked('data'), 2);
    held.data[0].open();
    await settle();
    assert.deepEqual(marked(), ['reg_kim']);

    // Nothing more for the next answer about the same person, nor for another visit
    held = null;
    close();
    open()();
    await settle();
    assert.deepEqual([asked('ich'), asked('data')], [4, 2]);
    assert.deepEqual(marked(), ['reg_kim']);
  });

  test(`${name}: the data arrives before the answer who one is`, async () => {
    cookie = 'kim';
    held = { ich: [], data: [] };
    const close = open();
    await settle();
    held.data[0].open();
    await settle();
    // For Kim, while this tab still knows Lea only: nobody is marked on suspicion
    assert.deepEqual(marked(), []);
    held.ich[0].open();
    await settle();
    assert.deepEqual(marked(), ['reg_kim']);
    assert.equal(asked('data'), 1);
    close();
  });

  test(`${name}: the answer who one is arrives before the data`, async () => {
    cookie = 'kim';
    held = { ich: [], data: [] };
    const close = open();
    await settle();
    held.ich[0].open();
    await settle();
    held.data[0].open();
    await settle();
    assert.deepEqual(marked(), ['reg_kim']);
    assert.equal(asked('data'), 1);
    close();
  });

  test(`${name}: data still asked for the old account is replaced once`, async () => {
    held = { ich: [], data: [] };
    nextPage();
    const close = keep();
    void load();
    await settle();
    cookie = 'kim';
    ladeIch();
    await settle();
    held.ich[0].open();
    await settle();
    held.data[0].open();
    await settle();
    assert.deepEqual(marked(), []);
    assert.equal(asked('data'), 2);
    held.data[1].open();
    await settle();
    assert.deepEqual(marked(), ['reg_kim']);
    assert.equal(asked('data'), 2);
    close();
  });

  for (const first of ['ich', 'data'] as const) {
    for (const [result, own] of [
      ['succeeds', ['reg_kim']],
      ['fails', []],
    ] as const) {
      test(`${name}: „Neu laden“ meanwhile ${result} and is not repeated, ${first} first`, async () => {
        open()();
        await settle();
        cookie = 'kim';
        fails = result === 'fails';
        held = { ich: [], data: [] };
        const close = open();
        await settle();
        assert.equal(asked('data'), 1);
        void reload();
        await settle();
        const request = stub.calls.at(-1)!;
        held[first][0].open();
        await settle();
        held[first === 'ich' ? 'data' : 'ich'][0].open();
        await settle();
        assert.equal(asked('data'), 2);
        assert.equal(request.signal?.aborted, false);
        assert.deepEqual(marked(), own);
        assert.equal(state().loading, false);
        assert.equal(state().error === null, result === 'succeeds');
        close();
      });
    }
  }

  test(`${name}: „Neu laden“ sent for the old account is replaced once`, async () => {
    open()();
    await settle();
    held = { ich: [], data: [] };
    const close = open();
    void reload();
    await settle();
    cookie = 'kim';
    held.ich[0].open();
    await settle();
    // Lea again: the change shows only with the next answer
    nextPage();
    ladeIch();
    await settle();
    held.ich[1].open();
    await settle();
    held.data[0].open();
    await settle();
    assert.deepEqual(marked(), []);
    held.data[1].open();
    await settle();
    assert.deepEqual(marked(), ['reg_kim']);
    assert.equal(asked('data'), 3);
    close();
  });

  // The list of events in the answer may be an old copy (`X-Stale`): the page asks again by itself
  for (const order of ['before the old copy', 'while the new one is read'] as const) {
    for (const [result, own] of [
      ['for Kim', ['reg_kim']],
      ['failed', []],
      ['still for Lea', ['reg_kim']],
    ] as const) {
      test(`${name}: who one is arrives ${order}, the new answer is ${result}`, async () => {
        held = { ich: [], data: [] };
        outdated = 1;
        const first = open();
        await settle();
        held.ich[0].open();
        await settle();
        /** The old copy arrives, and the request for the new one goes out. */
        const oldCopy = async (): Promise<void> => {
          cookie = result === 'still for Lea' ? 'lea' : 'kim';
          fails = result === 'failed';
          held!.data[0].open();
          await settle();
          cookie = 'kim';
          fails = false;
        };
        if (order === 'while the new one is read') await oldCopy();
        // Another tab logs in as Kim; here the next page shows the same Aktion
        cookie = 'kim';
        first();
        const close = open();
        await settle();
        held.ich[1].open();
        await settle();
        if (order === 'before the old copy') await oldCopy();
        assert.equal(asked('data'), 2);
        assert.equal(stub.calls.at(-1)!.signal?.aborted, false);
        held.data[1].open();
        await settle();
        if (result === 'still for Lea') {
          assert.deepEqual(marked(), []);
          held.data[2].open();
          await settle();
        }
        assert.equal(asked('data'), result === 'still for Lea' ? 3 : 2);
        assert.deepEqual(marked(), own);
        assert.equal(state().error === null, result !== 'failed');
        close();
      });
    }
  }

  test(`${name}: a failed reload marks nobody and is not repeated by itself`, async () => {
    open()();
    await settle();
    cookie = 'kim';
    fails = true;
    const close = open();
    await settle();
    assert.equal(asked('data'), 2);
    assert.deepEqual(marked(), []);
    close();
    // The next visit asks again
    fails = false;
    open()();
    await settle();
    assert.equal(asked('data'), 3);
    assert.deepEqual(marked(), ['reg_kim']);
  });

  test(`${name}: a page that closed loads nothing, the next visit does`, async () => {
    open()();
    await settle();
    cookie = 'kim';
    nextPage();
    ladeIch();
    await settle();
    assert.equal(asked('data'), 1);
    const close = open();
    await settle();
    assert.equal(asked('data'), 2);
    assert.deepEqual(marked(), ['reg_kim']);
    close();
  });
}

const zweite = `/intern/abrechnung/${EVENT}?kostenstelle=Zweite`;
const askedFor = (path: string): number => stub.calls.filter((call) => call.path === path).length;
const markedIn = (kostenstelle: string): string[] => eigeneVon(shownIn(kostenstelle).data) ?? [];
const shownIn = (kostenstelle: string): (typeof abrechnungStore)[string] =>
  abrechnungStore[abrechnungKey(EVENT, kostenstelle)];
/** As the page does: the choice loads, and its effect watches the chosen Kostenstelle. */
function choose(kostenstelle: string, stop?: () => void): () => void {
  void fetchAbrechnung(EVENT, kostenstelle);
  stop?.();
  return halteAbrechnungAktuell(EVENT, kostenstelle);
}

test('a Kostenstelle kept from the old account is loaded again when it is chosen later', async () => {
  let stop = choose('Zweite');
  await settle();
  assert.deepEqual(markedIn('Zweite'), ['reg_lea']);
  stop();

  // The page opens as Kim with the first Kostenstelle; only after that the second is chosen
  cookie = 'kim';
  nextPage();
  stop = choose('');
  ladeIch();
  await settle();
  assert.deepEqual(markedIn(''), ['reg_kim']);
  assert.equal(askedFor(zweite), 1);
  stop = choose('Zweite', stop);
  assert.deepEqual(markedIn('Zweite'), []);
  await settle();
  assert.deepEqual(markedIn('Zweite'), ['reg_kim']);
  assert.equal(askedFor(zweite), 2);
  // Back and forth: both are of the current account now
  stop = choose('', stop);
  stop = choose('Zweite', stop);
  await settle();
  assert.equal(askedFor(zweite), 2);
  assert.equal(askedFor(`/intern/abrechnung/${EVENT}`), 1);
  stop();
});

test('a Kostenstelle chosen before the answer who one is waits for it', async () => {
  choose('Zweite')();
  await settle();
  cookie = 'kim';
  held = { ich: [], data: [] };
  nextPage();
  let stop = choose('');
  ladeIch();
  await settle();
  held.data[0].open();
  await settle();
  // The answer of an earlier page about Lea is no reason to load anything
  stop = choose('Zweite', stop);
  await settle();
  assert.equal(askedFor(zweite), 1);
  assert.equal(askedFor(`/intern/abrechnung/${EVENT}`), 1);
  held.ich[0].open();
  await settle();
  held.data[1].open();
  await settle();
  assert.equal(askedFor(zweite), 2);
  assert.deepEqual(markedIn('Zweite'), ['reg_kim']);
  stop();
});

test('a Kostenstelle that is gone at the reload offers the others to choose from', async () => {
  choose('Zweite')();
  await settle();
  assert.equal(kostenstellenStore.data, null);
  cookie = 'kim';
  missing = zweite;
  nextPage();
  const stop = choose('Zweite');
  ladeIch();
  await settle();
  assert.equal(shownIn('Zweite').errorCode, 'KOSTENSTELLE_NOT_FOUND');
  assert.deepEqual(kostenstellenStore.data, [{ id: 'cun_1', name: 'Lager' }]);
  assert.equal(askedFor('/intern/kostenstellen'), 1);
  assert.equal(askedFor(zweite), 2);
  stop();
});
