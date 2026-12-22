import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { loadAhead } from '../src/lib/staffPageLoaders';
import { staffPageRequests, STAFF_REQUEST_PAGES } from '../src/lib/staffPageRequests';
import type { StaffRequest, StaffSource } from '../src/lib/staffPageRequests';
import { json } from './fixtures/fetch-stub';

/** The stores ask for exactly what the map of the pages says (`staffPageRequests.ts`). */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ALL_ROLES = ['team_leitende', 'team_admin', 'team_vorstand', 'team_kasse', 'team_verein'];
const QUERY: Record<string, string> = {
  '/leitendenbereich/aktionen/aktion': '?id=evt_Sola26',
  '/leitendenbereich/protokolle/protokoll': '?id=3',
  '/leitendenbereich/protokolle/praesentation': '?id=3',
  '/leitendenbereich/abstimmungen/abstimmung': '?id=3',
  '/leitendenbereich/reisetagebuch/tagebuch': '?id=3',
  '/leitendenbereich/blog/beitrag': '?id=7',
};
const ADDRESS: Record<string, string> = {
  '/leitendenbereich/abrechnung/detail': '/leitendenbereich/abrechnung/evt_Sola26?kostenstelle=K 1',
  '/leitendenbereich/sammelbestellungen/detail': '/leitendenbereich/sammelbestellungen/12',
};

function requestsOf(page: string): StaffRequest[] {
  const address = ADDRESS[page] ?? `${page}${QUERY[page] ?? ''}`;
  return staffPageRequests(page, new URL(address, 'https://example.org'), { roles: ALL_ROLES });
}

test('every source is loaded into its store with the address and header of the map', async () => {
  const seen = new Set<StaffSource>();
  for (const request of STAFF_REQUEST_PAGES.flatMap(requestsOf)) {
    if (seen.has(request.source)) continue;
    seen.add(request.source);
    const calls: [url: string, staleOk: boolean][] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push([url, new Headers(init.headers).get('x-stale-ok') === '1']);
      return json({ message: 'nein' }, 500);
    }) as typeof fetch;
    const loading = loadAhead(request);
    if (!loading) {
      assert.deepEqual(calls, [], request.source);
      continue;
    }
    await loading;
    assert.deepEqual(calls, [[request.url, request.staleOk]], request.source);
  }
  assert.ok(seen.size > 45);
});

test('what only some teams may see is left out until their role is known', () => {
  const urls = (page: string, roles?: string[]): string[] =>
    staffPageRequests(page, new URL(page, 'https://example.org'), { roles }).map(({ url }) => url);
  assert.ok(!urls('/leitendenbereich/kostenstellen').some((url) => url.includes('kostenstellen')));
  assert.ok(
    urls('/leitendenbereich/kostenstellen', ['team_leitende', 'team_kasse']).includes(
      '/api/intern/kostenstellen/summen'
    )
  );
  const mail = (id: string): string[] =>
    staffPageRequests(
      '/leitendenbereich/email',
      new URL(`https://example.org/leitendenbereich/email?postfach=${id}`),
      { bare: true }
    ).map(({ url }) => url);
  assert.deepEqual(mail('kontakt'), ['/api/intern/postfach/kontakt']);
  assert.deepEqual(mail('vorstand'), []);
});

test('an ID that does not look like one asks for nothing, and pointing at a link writes nothing', () => {
  const requests = (address: string, page: string, pointedAt = false): StaffSource[] =>
    staffPageRequests(page, new URL(address, 'https://example.org'), {
      bare: true,
      pointedAt,
    }).map(({ source }) => source);
  const aktion = '/leitendenbereich/aktionen/aktion';
  assert.deepEqual(requests(`${aktion}?id=../x`, aktion), []);
  assert.deepEqual(requests(aktion, aktion), []);
  assert.deepEqual(requests(`${aktion}?id=evt_1`, aktion, true), [
    'aktion',
    'aktionenKalender',
    'ich',
  ]);
  for (const page of ['anwesenheit', 'problemmeldungen', 'essensplanungen', 'schnupperanfragen']) {
    const path = `/leitendenbereich/${page}`;
    assert.deepEqual(requests(path, path, true), []);
    assert.equal(requests(path, path).length, 1);
  }
});
