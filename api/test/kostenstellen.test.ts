import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import { resetPlaywrightCopies } from '../lib/campflow-copies';
import * as env from '../lib/environment';
import { GetInternKostenstellenSummenEndpoint } from '../endpoints/intern-kostenstellen-summen';

const context = new InvocationContext({ functionName: 'kostenstellen-test' });

const KASSE = {
  identityProvider: 'aad',
  userId: 'test-kasse',
  userDetails: 'kasse@example.test',
  userRoles: ['authenticated', 'team_leitende', 'team_kasse'],
};

function request(query = '', principal: object | null = KASSE): HttpRequest {
  return new HttpRequest({
    url: `https://example.test/api/intern/kostenstellen/summen${query}`,
    method: 'GET',
    headers: principal
      ? { 'x-ms-client-principal': Buffer.from(JSON.stringify(principal)).toString('base64') }
      : {},
  });
}

function mockPlaywright(t: TestContext, status: number, body: unknown) {
  resetPlaywrightCopies();
  t.mock.method(env, 'getEnvironment', () => 'test-key');
  return t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
  );
}

const sums = (income: number, expenses: number, bookings: number) => ({
  income,
  expenses,
  balance: income + expenses,
  openIncome: 0,
  openExpenses: 0,
  bookings,
});

/** As the Playwright API answers `GET /campflow/kostenstellen/summen`. */
const ANSWER = {
  exportedAt: '2026-10-26T09:00:00.000Z',
  costUnits: [
    {
      id: 'cun_alt',
      name: 'Lager 2019',
      color: '#0d9488',
      archived: true,
      ...sums(0, 0, 0),
      years: [],
      yearTotals: [],
      categories: [],
    },
    {
      id: 'cun_lager',
      name: 'Stammeslager 2026',
      color: '#eab308',
      archived: false,
      ...sums(90, -120.8, 4),
      years: [2025, 2026],
      yearTotals: [
        { year: 2025, ...sums(0, -20.8, 1) },
        { year: 2026, ...sums(90, -100, 3), openIncome: 10, openExpenses: -0.1 },
      ],
      openIncome: 10,
      openExpenses: -0.1,
      categories: [
        {
          id: 'cat_fahrt',
          name: 'Fahrtkosten',
          sphere: 'purpose',
          ...sums(0, -120.8, 3),
          openExpenses: -0.1,
          yearTotals: [
            { year: 2025, ...sums(0, -20.8, 1) },
            { year: 2026, ...sums(0, -100, 2), openExpenses: -0.1 },
          ],
        },
        {
          id: null,
          name: '',
          sphere: null,
          ...sums(90, 0, 1),
          openIncome: 10,
          yearTotals: [{ year: 2026, ...sums(90, 0, 1), openIncome: 10 }],
        },
      ],
    },
    {
      id: 'cun_allgemein',
      name: 'Allgemein',
      color: 'red; background: url(x)',
      archived: false,
      ...sums(50, 0, 1),
      years: [2026],
      yearTotals: [{ year: 2026, ...sums(50, 0, 1) }],
      categories: [
        {
          id: 'cat_spenden',
          name: 'Spenden',
          sphere: 'unbekannt',
          ...sums(50, 0, 1),
          yearTotals: [{ year: 2026, ...sums(50, 0, 1) }],
        },
      ],
    },
  ],
};

test('Kostenstellen need a login', async (t) => {
  const fetch = mockPlaywright(t, 200, ANSWER);
  const response = await GetInternKostenstellenSummenEndpoint(request('', null), context);
  assert.equal(response.status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Kostenstellen are only for the teams Kasse and Vorstand', async (t) => {
  const fetch = mockPlaywright(t, 200, ANSWER);
  const leitende = { ...KASSE, userRoles: ['authenticated', 'team_leitende'] };
  const response = await GetInternKostenstellenSummenEndpoint(request('', leitende), context);
  assert.equal(response.status, 403);
  assert.equal(fetch.mock.callCount(), 0);

  const vorstand = { ...KASSE, userRoles: ['authenticated', 'team_leitende', 'team_vorstand'] };
  assert.equal(
    (await GetInternKostenstellenSummenEndpoint(request('', vorstand), context)).status,
    200
  );
  // The Leitendenbereich itself still needs the team Leitende
  const nurVorstand = { ...KASSE, userRoles: ['authenticated', 'team_vorstand'] };
  assert.equal(
    (await GetInternKostenstellenSummenEndpoint(request('', nurVorstand), context)).status,
    403
  );
});

test('Kostenstellen come from the Playwright API in cents, open ones first', async (t) => {
  const fetch = mockPlaywright(t, 200, ANSWER);
  const response = await GetInternKostenstellenSummenEndpoint(request(), context);
  assert.equal(response.status, 200);
  assert.equal(new Headers(response.headers).get('Cache-Control'), 'no-store');
  const url = new URL(String(fetch.mock.calls[0].arguments[0]));
  assert.equal(url.pathname, '/campflow/kostenstellen/summen');
  assert.equal(url.searchParams.get('refresh'), null);
  const zero = {
    incomeCent: 0,
    expensesCent: 0,
    balanceCent: 0,
    openIncomeCent: 0,
    openExpensesCent: 0,
    bookings: 0,
  };
  assert.deepEqual(response.jsonBody, {
    loadedAt: '2026-10-26T09:00:00.000Z',
    costUnits: [
      {
        id: 'cun_allgemein',
        name: 'Allgemein',
        color: null,
        archived: false,
        ...zero,
        incomeCent: 5000,
        balanceCent: 5000,
        bookings: 1,
        years: [2026],
        yearTotals: [{ year: 2026, ...zero, incomeCent: 5000, balanceCent: 5000, bookings: 1 }],
        categories: [
          {
            id: 'cat_spenden',
            name: 'Spenden',
            sphere: null,
            ...zero,
            incomeCent: 5000,
            balanceCent: 5000,
            bookings: 1,
            yearTotals: [{ year: 2026, ...zero, incomeCent: 5000, balanceCent: 5000, bookings: 1 }],
          },
        ],
      },
      {
        id: 'cun_lager',
        name: 'Stammeslager 2026',
        color: '#eab308',
        archived: false,
        incomeCent: 9000,
        expensesCent: -12080,
        balanceCent: -3080,
        openIncomeCent: 1000,
        openExpensesCent: -10,
        bookings: 4,
        years: [2025, 2026],
        yearTotals: [
          { year: 2025, ...zero, expensesCent: -2080, balanceCent: -2080, bookings: 1 },
          {
            year: 2026,
            incomeCent: 9000,
            expensesCent: -10000,
            balanceCent: -1000,
            openIncomeCent: 1000,
            openExpensesCent: -10,
            bookings: 3,
          },
        ],
        categories: [
          {
            id: 'cat_fahrt',
            name: 'Fahrtkosten',
            sphere: 'purpose',
            ...zero,
            expensesCent: -12080,
            balanceCent: -12080,
            openExpensesCent: -10,
            bookings: 3,
            yearTotals: [
              { year: 2025, ...zero, expensesCent: -2080, balanceCent: -2080, bookings: 1 },
              {
                year: 2026,
                ...zero,
                expensesCent: -10000,
                balanceCent: -10000,
                openExpensesCent: -10,
                bookings: 2,
              },
            ],
          },
          {
            id: null,
            name: '',
            sphere: null,
            ...zero,
            incomeCent: 9000,
            balanceCent: 9000,
            openIncomeCent: 1000,
            bookings: 1,
            yearTotals: [
              {
                year: 2026,
                ...zero,
                incomeCent: 9000,
                balanceCent: 9000,
                openIncomeCent: 1000,
                bookings: 1,
              },
            ],
          },
        ],
      },
      {
        id: 'cun_alt',
        name: 'Lager 2019',
        color: '#0d9488',
        archived: true,
        ...zero,
        years: [],
        yearTotals: [],
        categories: [],
      },
    ],
  });
});

test('Kostenstellen are exported again on request', async (t) => {
  const fetch = mockPlaywright(t, 200, ANSWER);
  const response = await GetInternKostenstellenSummenEndpoint(request('?refresh=true'), context);
  assert.equal(response.status, 200);
  const url = new URL(String(fetch.mock.calls[0].arguments[0]));
  assert.equal(url.searchParams.get('refresh'), 'true');
});

test('Kostenstellen answer 502 with a message when CampFlow fails or answers nonsense', async (t) => {
  mockPlaywright(t, 502, { error: 'Export abgebrochen' });
  const failed = await GetInternKostenstellenSummenEndpoint(request(), context);
  assert.equal(failed.status, 502);
  assert.match(JSON.stringify(failed.jsonBody), /KOSTENSTELLEN_UNAVAILABLE/);

  t.mock.restoreAll();
  mockPlaywright(t, 200, { exportedAt: 'gestern', costUnits: [] });
  assert.equal((await GetInternKostenstellenSummenEndpoint(request(), context)).status, 502);

  t.mock.restoreAll();
  mockPlaywright(t, 503, { error: 'nicht konfiguriert' });
  const unconfigured = await GetInternKostenstellenSummenEndpoint(request(), context);
  assert.equal(unconfigured.status, 502);
  assert.match(JSON.stringify(unconfigured.jsonBody), /kein CampFlow-Zugang/);
});

test('Kostenstellen without sums per year are refused instead of shown as 0', async (t) => {
  const ohneJahre = structuredClone(ANSWER);
  delete (ohneJahre.costUnits[1].categories[1] as { yearTotals?: unknown }).yearTotals;
  mockPlaywright(t, 200, ohneJahre);
  assert.equal((await GetInternKostenstellenSummenEndpoint(request(), context)).status, 502);

  t.mock.restoreAll();
  const ohneJahresliste = structuredClone(ANSWER);
  delete (ohneJahresliste.costUnits[0] as { years?: unknown }).years;
  mockPlaywright(t, 200, ohneJahresliste);
  assert.equal((await GetInternKostenstellenSummenEndpoint(request(), context)).status, 502);
});
