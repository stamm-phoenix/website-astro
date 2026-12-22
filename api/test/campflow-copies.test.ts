import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { GetInternAbrechnungKostenstellenEndpoint } from '../endpoints/intern-abrechnung-kostenstellen';
import { GetInternAktionenEndpoint } from '../endpoints/intern-aktionen';
import { GetInternBeitraegeEndpoint } from '../endpoints/intern-beitraege';
import { GetInternBeitraegeMeineEndpoint } from '../endpoints/intern-beitraege-meine';
import { BelegeCampflow } from '../endpoints/intern-pflege-belege-campflow';
import * as aktionArt from '../lib/aktion-art';
import { resetCampflowLoads } from '../lib/campflow';
import * as copies from '../lib/campflow-copies';
import { createCampflowFee } from '../lib/campflow-fees';
import { warmCampflowCopies } from '../lib/campflow-warm';
import { resetEigeneBeitraege } from '../lib/eigene-beitraege';
import { forgetIch } from '../lib/personen';
import * as policy from '../lib/external-write-policy';
import { ensureCampflowExpenseAssignment, uploadCampflowBeleg } from '../lib/playwright-writes';
import * as deployment from '../lib/runtime-deployment';
import { AKTIONEN, ask, MINUTE, mockServices, settle } from './fixtures/campflow-services';
import type { Services } from './fixtures/campflow-services';

function setup(t: TestContext): Services {
  copies.resetPlaywrightCopies();
  resetCampflowLoads();
  resetEigeneBeitraege();
  forgetIch();
  return mockServices(t);
}

const UPLOAD = {
  filename: 'x.jpg',
  content: new Uint8Array([1]),
  description: 'x',
  date: '2026-12-01',
  amountCent: 1,
  disburser: null,
  costUnit: 'cun_1',
  category: 'cat_1',
};

for (const { name, endpoint, cold, outdated } of [
  {
    name: 'Kostenstellen',
    endpoint: GetInternAbrechnungKostenstellenEndpoint,
    cold: { playwright: 1, campflow: 0 },
    outdated: { playwright: 1, campflow: 0 },
  },
  {
    name: 'Belege in CampFlow',
    endpoint: BelegeCampflow,
    // The linked person and the member list, for the own Auslagen
    cold: { playwright: 1, campflow: 2 },
    outdated: { playwright: 1, campflow: 0 },
  },
  {
    name: 'Meine Beiträge',
    endpoint: GetInternBeitraegeMeineEndpoint,
    // The same two and the registrations of every Aktion
    cold: { playwright: 1, campflow: 2 + AKTIONEN.length },
    outdated: { playwright: 1, campflow: 0 },
  },
]) {
  test(`${name}: an outdated answer comes at once, the new one afterwards`, async (t) => {
    const services = setup(t);
    const count = () => {
      const calls = services.take();
      const playwright = calls.filter((call) => call.startsWith('playwright')).length;
      return { playwright, campflow: calls.length - playwright };
    };

    const first = await ask(endpoint);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.outdated, false);
    assert.deepEqual(count(), cold);

    t.mock.timers.tick(MINUTE / 2);
    const fresh = await ask(endpoint);
    assert.deepEqual(fresh, first);
    assert.deepEqual(count(), { playwright: 0, campflow: 0 });

    // Nothing answers any more, so this answer cannot have waited for a service
    t.mock.timers.tick(30 * MINUTE);
    services.hold();
    const old = await ask(endpoint);
    assert.deepEqual(old, { ...first, outdated: true });
    assert.deepEqual(count(), outdated);

    let answered = false;
    const next = ask(endpoint, { strict: true }).finally(() => (answered = true));
    await settle();
    assert.equal(answered, false);
    services.release();
    assert.equal((await next).outdated, false);
    const { playwright } = count();
    assert.equal(playwright, 0, 'the waiting request joins the running one');
  });
}

test('Aktionen: the outdated list comes at once and holds no old list for writes', async (t) => {
  const services = setup(t);
  t.mock.method(aktionArt, 'withAktionArt', async (events: unknown) => events);
  await ask(GetInternAktionenEndpoint);
  assert.equal(services.take().length, 1);
  t.mock.timers.tick(10 * MINUTE);
  services.hold();
  assert.equal((await ask(GetInternAktionenEndpoint)).outdated, true);
  services.release();
  assert.equal((await ask(GetInternAktionenEndpoint, { strict: true })).outdated, false);
  assert.deepEqual(services.take(), ['campflow /events']);
});

test('the registrations are compared again after an hour, without holding up the page', async (t) => {
  const services = setup(t);
  const first = await ask(GetInternBeitraegeMeineEndpoint);
  services.take();
  t.mock.timers.tick(61 * MINUTE);
  services.hold();
  const old = await ask(GetInternBeitraegeMeineEndpoint);
  assert.deepEqual(old, { ...first, outdated: true });
  services.release();
  await settle();
  const calls = services.take();
  assert.equal(calls.filter((call) => call.includes('/lists/evt_')).length, AKTIONEN.length);
});

test('a changed link in „Personen“ takes effect with the next request', async (t) => {
  const services = setup(t);
  const own = async () =>
    ((await ask(GetInternBeitraegeMeineEndpoint)).body as { ich: Record<string, boolean> }).ich;
  assert.ok(Object.values(await own()).every((mine) => mine));
  services.link.personId = 'per_Ben';
  const changed = await own();
  assert.equal(Object.keys(changed).length, AKTIONEN.length);
  assert.ok(Object.values(changed).every((mine) => !mine));
});

test('registrations are not kept while the member list does not answer', async (t) => {
  const services = setup(t);
  services.override.answer = (url) =>
    url.pathname === '/lists/member/persons' ? new Response('', { status: 503 }) : undefined;
  const ich = async () =>
    ((await ask(GetInternBeitraegeMeineEndpoint)).body as { ich: Record<string, boolean> }).ich;
  // The page decides by the names meanwhile
  assert.deepEqual(await ich(), {});
  services.override.answer = undefined;
  t.mock.timers.tick(11 * MINUTE);
  assert.equal(Object.keys(await ich()).length, AKTIONEN.length);
});

test('refresh=true reads CampFlow again and replaces the copy', async (t) => {
  const services = setup(t);
  const loadedAt = (answer: { body: unknown }) => (answer.body as { loadedAt: string }).loadedAt;
  await ask(GetInternBeitraegeEndpoint);
  t.mock.timers.tick(MINUTE);
  services.take();
  const refreshed = await ask(GetInternBeitraegeEndpoint, { query: '?refresh=true' });
  assert.deepEqual(services.take(), ['playwright /campflow/beitraege?refresh=true']);
  assert.equal(loadedAt(refreshed), '2026-12-22T09:01:00.000Z');
  assert.equal(loadedAt(await ask(GetInternBeitraegeEndpoint)), loadedAt(refreshed));
  assert.deepEqual(services.take(), []);
});

test('errors and unusable answers are not kept', async (t) => {
  const services = setup(t);
  for (const response of [new Response('', { status: 504 }), Response.json({ fees: 'x' })]) {
    services.override.answer = () => response;
    assert.equal((await ask(GetInternBeitraegeEndpoint)).status, 502);
  }
  services.override.answer = undefined;
  assert.equal((await ask(GetInternBeitraegeEndpoint)).status, 200);
});

/** Reads everything once and returns which of it is asked for again after `write`. */
async function readAgainAfter(services: Services, write: () => Promise<unknown>) {
  const readAll = async () => {
    await copies.loadBeitraege();
    await copies.loadAktionBeitraege('evt_1');
    await copies.loadCampflowBelege();
    await copies.loadKostenstellen();
    await copies.loadKostenstellenSummen();
    await copies.loadEinzelnachweise('Lager');
  };
  await readAll();
  services.take();
  await readAll();
  assert.deepEqual(services.take(), []);
  await write().catch(() => undefined);
  services.take();
  await readAll();
  return services.take().map((call) => call.replace('playwright /campflow/', ''));
}

for (const [result, status] of [
  ['done', 201],
  ['unclear', 504],
] as const) {
  test(`an uploaded receipt (${result}) forgets receipts, sums and entries`, async (t) => {
    const services = setup(t);
    services.override.answer = (_url, init) =>
      init.method === 'POST'
        ? Response.json({ created: true, number: '2026-1' }, { status })
        : undefined;
    assert.deepEqual(await readAgainAfter(services, () => uploadCampflowBeleg(UPLOAD)), [
      'belege',
      'kostenstellen/summen',
      'einzelnachweise?costUnit=Lager',
    ]);
  });

  test(`a new Kostenstelle (${result}) forgets every list that names it`, async (t) => {
    const services = setup(t);
    services.override.answer = (_url, init) =>
      init.method === 'PUT' ? Response.json({}, { status }) : undefined;
    const write = () => ensureCampflowExpenseAssignment('Neu', 'Bestellungen', 'business');
    assert.deepEqual(await readAgainAfter(services, write), [
      'belege',
      'kostenstellen',
      'kostenstellen/summen',
    ]);
  });

  test(`a new Beitrag (${result}) forgets Beiträge, sums and entries`, async (t) => {
    const services = setup(t);
    const snapshot = {
      personId: 'per_A',
      amount: 100,
      description: 'x',
      orderId: '1',
      campaignId: '1',
      revision: 'a'.repeat(64),
    };
    services.override.answer = (_url, init) =>
      init.method === 'POST'
        ? Response.json(
            {
              data: [
                { id: 'fee_1', reference: 'A', amount: 100, description: 'x', person_id: 'per_A' },
              ],
            },
            { status }
          )
        : undefined;
    assert.deepEqual(await readAgainAfter(services, () => createCampflowFee(snapshot)), [
      'beitraege',
      'aktionen/evt_1/beitraege',
      'kostenstellen/summen',
      'einzelnachweise?costUnit=Lager',
    ]);
  });
}

test('the check before a financial write asks the service despite a fresh copy', async (t) => {
  const services = setup(t);
  await copies.loadKostenstellen();
  services.take();
  services.override.answer = () =>
    Response.json({
      data: [
        {
          id: 'cun_1',
          name: 'Lager',
          archived: false,
          categories: [{ name: 'Bestellungen', sphere: 'business' }],
        },
      ],
    });
  await ensureCampflowExpenseAssignment('Lager', 'Bestellungen', 'business');
  assert.deepEqual(services.take(), ['playwright /campflow/kostenstellen']);
});

test('warming reads the four lists once and swallows failures', async (t) => {
  const services = setup(t);
  services.override.answer = () => new Response('', { status: 500 });
  warmCampflowCopies();
  await settle();
  const all = [
    'campflow /events',
    'playwright /campflow/beitraege',
    'playwright /campflow/belege',
    'playwright /campflow/kostenstellen',
  ];
  assert.deepEqual(services.take().sort(), all);
  // Not again right after a failure
  warmCampflowCopies();
  assert.deepEqual(services.take(), []);
  services.override.answer = undefined;
  t.mock.timers.tick(MINUTE);
  warmCampflowCopies();
  await settle();
  assert.deepEqual(services.take().sort(), all);
  warmCampflowCopies();
  assert.deepEqual(services.take(), []);
});

test('warming does nothing without access, in previews and where reads are not allowed', async (t) => {
  const services = setup(t);
  const writable = deployment as { PREVIEW_DATABASE: string | null };
  writable.PREVIEW_DATABASE = 'website-pr-7';
  warmCampflowCopies();
  writable.PREVIEW_DATABASE = null;
  const reads = t.mock.method(policy, 'assertProductionIntegrationReadsAllowed', () => {
    throw new Error('disabled');
  });
  warmCampflowCopies();
  reads.mock.restore();
  delete process.env.CAMPFLOW_API_TOKEN;
  delete process.env.PLAYWRIGHT_API_KEY;
  warmCampflowCopies();
  await settle();
  assert.deepEqual(services.take(), []);
});
