import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import type { HttpResponseInit } from '@azure/functions';
import * as db from '../../lib/db';
import * as taskDirectory from '../../lib/task-directory';

/**
 * CampFlow and the Playwright API as stand-ins that count their requests, and a database that
 * knows only the link of the login to a CampFlow person, so the endpoints run without SQL Server.
 */

export const LOGIN = 'mia@example.test';
export const MINUTE = 60_000;
/** Aktionen with an open Beitrag each, as many as the start page meets in production. */
export const AKTIONEN = Array.from({ length: 11 }, (_, i) => `evt_${i + 1}`);

const EUROS = { amount: 10, dueAmount: 10, paidAmount: 0, openAmount: 10 };

function answer(url: URL): unknown {
  const loadedAt = new Date().toISOString();
  const { pathname } = url;
  if (url.hostname === 'api.campflow.de') {
    if (pathname === '/events') return { data: [{ id: 'evt_1', title: 'Lager' }] };
    const person = /^\/lists\/member\/persons\/(.+)$/.exec(pathname)?.[1];
    const email = (id: string) => (id === 'per_Mia' ? 'mia@example.org' : 'ben@example.org');
    const first = (id: string) => (id === 'per_Mia' ? 'Mia' : 'Ben');
    const member = (id: string) => ({
      id,
      name: { first_name: first(id), last_name: 'Test' },
      primary_email: email(id),
    });
    if (person) return { data: member(person) };
    if (pathname === '/lists/member/persons')
      return { data: [member('per_Mia'), member('per_Ben')] };
    const aktion = /^\/lists\/(evt_\d+)\/persons$/.exec(pathname)?.[1];
    if (aktion)
      return {
        data: [
          { id: `per_Mia${aktion}`, primary_email: 'mia@example.org' },
          { id: `per_Ben${aktion}`, primary_email: 'ben@example.org' },
        ],
      };
  }
  if (pathname === '/campflow/beitraege')
    return {
      loadedAt,
      batches: AKTIONEN.map((eventId) => ({
        id: `bat_${eventId}`,
        name: eventId,
        type: 'event',
        eventId,
        feeCount: 1,
        settledCount: 0,
        totalAmount: 10,
        openAmount: 10,
        refundAmount: 0,
      })),
      fees: AKTIONEN.map((eventId) => ({
        ...EUROS,
        id: `fee_${eventId}`,
        batch: { id: `bat_${eventId}`, name: eventId },
        payer: 'Jemand',
        payerId: `per_Mia${eventId}`,
        date: '2026-10-01',
        status: 'unpaid',
      })),
    };
  if (pathname === '/campflow/belege')
    return {
      loadedAt,
      costUnits: [],
      receipts: [
        {
          id: 'exp_1',
          status: 'open',
          amountEur: -1,
          openAmountEur: -1,
          paidBy: 'Mia Test',
          costUnits: [],
          categories: [],
        },
      ],
    };
  if (pathname === '/campflow/kostenstellen')
    return { data: [{ id: 'cun_1', name: 'Lager', archived: false, categories: [] }] };
  if (pathname === '/campflow/kostenstellen/summen') return { exportedAt: loadedAt, costUnits: [] };
  if (pathname === '/campflow/einzelnachweise')
    return { costUnit: { id: 'cun_1', name: 'Lager' }, entries: [] };
  const eventId = /^\/campflow\/aktionen\/(.+)\/beitraege$/.exec(pathname)?.[1];
  if (eventId) return { eventId, loadedAt, persons: [] };
  throw new Error(`Unexpected request ${pathname}`);
}

export interface Services {
  /** Requests since the last `take`, as `playwright /path` or `campflow /path`. */
  take: () => string[];
  /** The CampFlow person linked to the login. */
  link: { personId: string };
  /** Holds back every answer until `release`. */
  hold: () => void;
  release: () => void;
  /** Answers instead of the stand-in where it returns a response. */
  override: { answer?: (url: URL, init: RequestInit) => Response | undefined };
}

export function mockServices(t: TestContext): Services {
  const values = { CAMPFLOW_API_TOKEN: 'test-token', PLAYWRIGHT_API_KEY: 'test-key' };
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  }
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-22T09:00:00Z') });

  let calls: string[] = [];
  let gate: Promise<void> | undefined;
  let open = (): void => undefined;
  const services: Services = {
    take() {
      const taken = calls;
      calls = [];
      return taken;
    },
    link: { personId: 'per_Mia' },
    hold() {
      gate = new Promise((resolve) => (open = resolve));
    },
    release() {
      gate = undefined;
      open();
    },
    override: {},
  };
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(input);
    const service = url.hostname === 'api.campflow.de' ? 'campflow' : 'playwright';
    const method = init.method ? `${init.method} ` : '';
    calls.push(`${service} ${method}${url.pathname}${url.search}`);
    await gate;
    return services.override.answer?.(url, init) ?? Response.json(answer(url));
  });
  const query = (table: string) => {
    const chain = {
      select: () => chain,
      where: () => chain,
      execute: async () => [],
      executeTakeFirst: async () =>
        table === 'organisation.person'
          ? { campflow_person_id: services.link.personId }
          : undefined,
    };
    return chain;
  };
  t.mock.method(db, 'getDb', () => ({ selectFrom: query }));
  t.mock.method(taskDirectory, 'getTaskDirectoryUsers', async () => [
    { login: LOGIN, name: 'Mia Test', givenName: 'Mia' },
  ]);
  return services;
}

type Endpoint = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;

/** Asks an endpoint like a page that can show an outdated answer, or with `strict` like one that waits. */
export async function ask(
  endpoint: Endpoint,
  { strict = false, query = '', params = {} as Record<string, string> } = {}
): Promise<{ status: number; body: unknown; outdated: boolean }> {
  const principal = {
    identityProvider: 'aad',
    userId: LOGIN,
    userDetails: LOGIN,
    userRoles: ['authenticated', 'team_leitende', 'team_kasse'],
  };
  const response = await endpoint(
    new HttpRequest({
      url: `https://example.test/api/intern/x${query}`,
      method: 'GET',
      params,
      headers: {
        'x-ms-client-principal': Buffer.from(JSON.stringify(principal)).toString('base64'),
        ...(strict ? {} : { 'x-stale-ok': '1' }),
      },
    }),
    new InvocationContext({ functionName: 'campflow-copies-test' })
  );
  return {
    status: response.status ?? 200,
    body: response.jsonBody,
    outdated: new Headers(response.headers).get('x-stale') === '1',
  };
}

/** Lets everything run that waits for no timer. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}
