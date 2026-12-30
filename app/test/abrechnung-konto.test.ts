import '../../web/test/setup/svelte-runes';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

/**
 * A Kostenstelle kept from another account that cannot be loaded again, watched by an effect of
 * Svelte as on the page: asked for once, and the choice of another one stays.
 */
// `bun test` takes the `svelte` for servers, whose `untrack` does nothing. The one of `web/`, like
// the stores: an effect of another copy would not see their state
const client = await import('../../web/node_modules/svelte/src/index-client.js' as string);
void mock.module(
  Bun.resolveSync('svelte', fileURLToPath(new URL('../../web/src/lib', import.meta.url))),
  () => client
);

const scope = globalThis as unknown as Record<string, unknown>;
const realFetch = globalThis.fetch;
const { document: realDocument, window: realWindow } = scope;
scope.document = Object.assign(new EventTarget(), { getElementById: () => null });
scope.window = {};

const { oeffneAbrechnung } = await import('../../web/test/fixtures/abrechnungSeite.svelte');
const store = await import('../../web/src/lib/abrechnungStore.svelte');
const { authStore } = await import('../../web/src/lib/authStore.svelte');
const { leaveEarlyAnswers } = await import('../../web/src/lib/earlyRequests');
const { eigeneVon, ladeIch } = await import('../../web/src/lib/ichStore.svelte');

const EVENT = 'evt_Sola26';
const zweite = `/api/intern/abrechnung/${EVENT}?kostenstelle=Zweite`;
let cookie = 'lea';
/** What the second Kostenstelle answers with instead of its data. */
let failure: { status: number; code: string } | null = null;
let calls: string[] = [];
const askedFor = (url: string): number => calls.filter((call) => call === url).length;
const shown = () => store.abrechnungStore[store.abrechnungKey(EVENT, 'Zweite')];
/** Long enough for a loop to show, which would ask again with every turn. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    client.flushSync();
  }
}

beforeEach(() => {
  cookie = 'lea';
  failure = null;
  calls = [];
  store.forgetAbrechnungen();
  leaveEarlyAnswers([]);
  authStore.principal = { userId: 'lea', userDetails: 'lea' } as typeof authStore.principal;
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    // Stops a loop, so the test fails instead of never ending
    if (calls.length > 40) return new Promise(() => {});
    if (url === '/api/intern/ich') return Response.json({ login: cookie, campflow: null });
    if (url === '/api/intern/kostenstellen') return Response.json([{ id: 'cun_1', name: 'Lager' }]);
    if (failure && url === zweite)
      return Response.json({ code: failure.code, message: 'Fehler' }, { status: failure.status });
    return Response.json({
      event: { id: EVENT },
      persons: [],
      ich: [`reg_${cookie}`],
      login: cookie,
    });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
process.on('exit', () => Object.assign(scope, { document: realDocument, window: realWindow }));

test('the page watches the Kostenstelle with the effect tested here', () => {
  const page = readFileSync(
    new URL('../../web/src/components/abrechnung/AbrechnungDetail.svelte', import.meta.url),
    'utf8'
  );
  expect(page).toContain(
    '$effect(() => (eventId ? halteAbrechnungAktuell(eventId, kostenstelle) : undefined));'
  );
});

for (const [status, code] of [
  [404, 'KOSTENSTELLE_NOT_FOUND'],
  [502, 'UPSTREAM_ERROR'],
] as const) {
  test(`a kept Kostenstelle that answers ${status} now is asked for once`, async () => {
    const lea = oeffneAbrechnung(EVENT, 'Zweite');
    ladeIch();
    await settle();
    expect(eigeneVon(shown().data)).toEqual(['reg_lea']);
    lea.schliesse();

    cookie = 'kim';
    failure = { status, code };
    leaveEarlyAnswers([]);
    const seite = oeffneAbrechnung(EVENT, '');
    ladeIch();
    await settle();
    expect(askedFor(zweite)).toBe(1);

    const laeufe = seite.laeufe();
    seite.waehle('Zweite');
    await settle();
    expect(askedFor(zweite)).toBe(2);
    // The choice itself is what the effect follows, not the state of the load
    expect(seite.laeufe()).toBe(laeufe + 1);
    // The error, and with it the picker, stays
    expect(shown().errorCode).toBe(code);
    expect(shown().loading).toBe(false);
    expect(eigeneVon(shown().data)).toEqual([]);
    if (status === 404) expect(store.kostenstellenStore.data).toHaveLength(1);

    // Away and back while it still fails: the visit asks once, and its failure is the answer
    seite.waehle('');
    await settle();
    seite.waehle('Zweite');
    await settle();
    expect(askedFor(zweite)).toBe(3);
    expect(shown().errorCode).toBe(code);
    expect(eigeneVon(shown().data)).toEqual([]);

    if (status === 404) {
      // The page offers the other Kostenstellen; „Erneut versuchen“ there repeats only their list
      await store.fetchKostenstellen({ force: true });
      await settle();
      expect(askedFor('/api/intern/kostenstellen')).toBeGreaterThan(1);
      expect(askedFor(zweite)).toBe(3);
    } else {
      // „Erneut versuchen“ of the Abrechnung: one request, also when it fails again
      await store.fetchAbrechnung(EVENT, 'Zweite', { force: true });
      await settle();
      expect(askedFor(zweite)).toBe(4);
      expect(shown().errorCode).toBe(code);
    }

    // It works again: chosen anew, once more, and for the current account
    failure = null;
    const bisher = askedFor(zweite);
    seite.waehle('');
    await settle();
    seite.waehle('Zweite');
    await settle();
    expect(askedFor(zweite)).toBe(bisher + 1);
    expect(shown().errorCode).toBeNull();
    expect(eigeneVon(shown().data)).toEqual(['reg_kim']);
    // One run for each choice
    expect(seite.laeufe()).toBe(laeufe + 5);
    seite.schliesse();
  });
}
