import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { json, stubFetch } from './fixtures/fetch-stub';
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
const { fetchAbrechnung, abrechnungKey, abrechnungStore } =
  await import('../src/lib/abrechnungStore.svelte');
const { campflowDetailStore, fetchCampflowEvent } = await import('../src/lib/campflowStore.svelte');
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
let stub: ReturnType<typeof stubFetch>;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));
const nextPage = (): void => leaveEarlyAnswers([] as StaffRequest[]);

beforeEach(() => {
  cookie = 'lea';
  scope.window = {};
  authStore.principal = {
    userId: 'lea',
    userDetails: 'Lea@example.org',
    claims: [{ typ: 'name', val: 'Lea Muster' }],
  } as unknown as typeof authStore.principal;
  stub = stubFetch(({ path }) => {
    if (path === '/intern/ich')
      return json({
        login: `${cookie}@example.org`,
        campflow: { id: `per_${cookie}`, firstName: cookie, lastName: 'Muster' },
      });
    return json({
      event: { id: EVENT },
      persons: [lea, kim, namesake],
      ich: [`reg_${cookie}`],
      login: `${cookie}@example.org`,
    });
  });
});
afterEach(() => {
  stub.restore();
  delete scope.window;
  scope.document = realDocument;
});

const sources = {
  Fahrten: {
    load: () => fetchCampflowEvent(EVENT),
    answer: () => campflowDetailStore.data[EVENT],
  },
  Abrechnung: {
    load: () => fetchAbrechnung(EVENT),
    answer: () => abrechnungStore[abrechnungKey(EVENT)].data,
  },
};

for (const [name, { load, answer }] of Object.entries(sources)) {
  const asked = (): number => stub.calls.filter(({ path }) => path !== '/intern/ich').length;
  const marked = (): string[] =>
    [lea, kim, namesake]
      .filter((person) => isIchCampflow(person as unknown as Person, eigeneVon(answer())))
      .map(({ id }) => id);

  test(`${name}: what the server matched counts for its account and no longer for the next`, async () => {
    nextPage();
    ladeIch();
    await load();
    await settle();
    assert.deepEqual(marked(), ['reg_lea']);

    // „Neu anmelden“ in another tab as Kim; a page here asks who one is
    cookie = 'kim';
    nextPage();
    ladeIch();
    await settle();
    assert.ok(!marked().includes('reg_lea'));
    // Nor by the name of the login this tab still has
    assert.equal(isIch({ name: 'Lea Muster' }), false);

    // The next visit asks the server again, whose answer has priority: the namesake is not „ich“
    nextPage();
    const before = asked();
    await load();
    assert.equal(asked(), before + 1);
    assert.deepEqual(marked(), ['reg_kim']);
    // And keeps it as before
    await load();
    assert.equal(asked(), before + 1);
  });
}
