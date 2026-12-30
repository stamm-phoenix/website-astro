import assert from 'node:assert/strict';
import { after } from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest } from '@azure/functions';
import type { HttpResponseInit, InvocationContext } from '@azure/functions';
import { EssensplanungLive, NikolausFahrtLive, ProtokollLive } from '../endpoints/live';
import { EssensplanungStand } from '../endpoints/essensplanung-planung';
import { GetInternNikolausFahrtEndpoint } from '../endpoints/intern-nikolaus-fahrt';
import { getDb, inTransaction } from '../lib/db';
import { ladeAnsicht } from '../lib/essen-ansicht';
import type { PlanungAnsicht } from '../lib/essen-planung-model';
import { ladeStand } from '../lib/essen-stand';
import { ladeZugang } from '../lib/essen-zugang';
import { FAHRT_LIVE, PLANUNG_LIVE, PROTOKOLL_LIVE } from '../lib/live-quellen';
import { offeneLiveStreams } from '../lib/live-stream';
import type { LiveQuelle } from '../lib/live-verteiler';
import { invalidateNikolausSettingsCache } from '../lib/nikolaus-settings-cache';
import { getNikolausSettingsForRead } from '../lib/nikolaus-staff';
import { setTeamName } from '../lib/nikolaus-team-names';
import { createEditorProtokoll, releaseSperre, takeSperre } from '../lib/protokoll-editor';
import { getEditorLive } from '../lib/protokoll-editor-live';
import { dbTest, recordQueries } from './fixtures/database';
import { anlegen, call, captureMails, context } from './fixtures/essensplanung';
import { insertBooking, insertDispo } from './fixtures/nikolaus-data';

/** The live connections with a real database: who may open one and what counts as a change. */

// The timers of the live connections never keep a process running; a server does that itself
const wach = setInterval(() => undefined, 1000);
after(() => clearInterval(wach));

const TAG = '2026-12-05';
const TAB = 'tab-a-0123456789abcdef';

type Endpunkt = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;

function anfrage(
  t: TestContext,
  endpunkt: Endpunkt,
  { rollen, id, query = '' }: { rollen?: string[]; id?: string; query?: string } = {}
): Promise<HttpResponseInit> {
  const principal = { identityProvider: 'aad', userId: 'a', userDetails: 'a@example.test' };
  return endpunkt(
    new HttpRequest({
      url: `https://www.stamm-phoenix.de/api/intern/test/ereignisse${query}`,
      method: 'GET',
      headers: rollen
        ? {
            'x-ms-client-principal': Buffer.from(
              JSON.stringify({ ...principal, userRoles: ['authenticated', ...rollen] })
            ).toString('base64'),
          }
        : {},
      params: id ? { id } : {},
    }),
    context(t)
  );
}

function leser(response: HttpResponseInit) {
  assert.equal(response.status, 200);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  return {
    naechstes: async (): Promise<string | null> => {
      const { done, value } = await reader.read();
      return done ? null : new TextDecoder().decode(value);
    },
    schliesse: () => reader.cancel(),
  };
}

const stand = async (quelle: LiveQuelle, key: string | number): Promise<string | undefined> =>
  (await quelle.lies([String(key)])).get(String(key));

dbTest('the link of a Planung opens a connection until it is replaced', async (t) => {
  const { token, ansicht } = await anlegen(t, captureMails(t));
  const oeffne = (mit?: string) =>
    call(t, EssensplanungLive, 'GET', 'planung/ereignisse', { token: mit });
  assert.equal((await oeffne()).status, 404);
  assert.equal((await oeffne('x'.repeat(43))).status, 404);

  const stream = leser(await oeffne(token));
  assert.equal(await stream.naechstes(), `event: stand\ndata: "${ansicht.stand}"\n\n`);
  // Saved past this replica: only the database knows
  await getDb()
    .updateTable('essen.planung')
    .set({ aenderung_seq: '99' })
    .where('id', '=', ansicht.id)
    .execute();
  const zugang = await ladeZugang(token);
  assert.equal(
    await stream.naechstes(),
    `event: stand\ndata: "${(await ladeStand(zugang)).stand}"\n\n`
  );

  await getDb()
    .updateTable('essen.mitglied')
    .set({ entzogen_am: new Date() })
    .where('planung_id', '=', ansicht.id)
    .execute();
  await getDb()
    .updateTable('essen.planung')
    .set({ aenderung_seq: '100' })
    .where('id', '=', ansicht.id)
    .execute();
  assert.equal(await stream.naechstes(), null, 'ends without telling of the change');
  assert.equal(offeneLiveStreams(), 0);
});

dbTest('several Planungen are read in one go, a deleted one is missing', async (t) => {
  const mails = captureMails(t);
  const erste = await anlegen(t, mails);
  const zweite = await anlegen(t, mails);
  const staende = await PLANUNG_LIVE.lies([
    String(erste.ansicht.id),
    String(zweite.ansicht.id),
    '0',
  ]);
  assert.deepEqual(
    [...staende].sort(),
    [
      [String(erste.ansicht.id), erste.ansicht.stand],
      [String(zweite.ansicht.id), zweite.ansicht.stand],
    ].sort()
  );
});

dbTest(
  'minutes: only for Leitende; text and writer count, renewing the lock does not',
  async (t) => {
    const id = await createEditorProtokoll(
      { title: 'Runde', date: '2026-11-13', beginn: '19:30' },
      {},
      'a'
    );
    const text = String(id);
    assert.equal((await anfrage(t, ProtokollLive, { id: text })).status, 401);
    assert.equal((await anfrage(t, ProtokollLive, { id: text, rollen: ['x'] })).status, 403);
    const rollen = ['team_leitende'];
    assert.equal((await anfrage(t, ProtokollLive, { id: '999999', rollen })).status, 404);
    assert.equal((await anfrage(t, ProtokollLive, { id: 'x', rollen })).status, 404);

    const stream = leser(await anfrage(t, ProtokollLive, { id: text, rollen }));
    const frei = await stand(PROTOKOLL_LIVE, id);
    assert.equal(await stream.naechstes(), `event: stand\ndata: "${frei}"\n\n`);
    const person = { login: 'a@example.test', name: 'Anna' };
    await takeSperre(id, { token: TAB, aktiverPunkt: null, uebernehmen: false }, person);
    const gesperrt = await stand(PROTOKOLL_LIVE, id);
    assert.notEqual(gesperrt, frei);
    assert.equal(await stream.naechstes(), `event: stand\ndata: "${gesperrt}"\n\n`);
    await stream.schliesse();

    await getDb()
      .updateTable('protokoll.sperre')
      .set({ until: new Date(Date.now() + 90_000) })
      .execute();
    assert.equal(await stand(PROTOKOLL_LIVE, id), gesperrt);
    await getDb().updateTable('protokoll.sperre').set({ aktiver_punkt: 'p1' }).execute();
    const anPunkt = await stand(PROTOKOLL_LIVE, id);
    assert.notEqual(anPunkt, gesperrt);
    await getDb()
      .updateTable('protokoll.sperre')
      .set({ until: new Date(Date.now() - 1000) })
      .execute();
    assert.notEqual(await stand(PROTOKOLL_LIVE, id), anPunkt);
    await releaseSperre(id, TAB);
    assert.equal(await stand(PROTOKOLL_LIVE, id), frei);
    await getDb().updateTable('protokoll.protokoll').set({ title: 'Neu' }).execute();
    assert.notEqual(await stand(PROTOKOLL_LIVE, id), frei);
  }
);

dbTest('a Nikolaus day: every part of the routes counts, another day does not', async (t) => {
  const rollen = ['team_leitende'];
  const query = `?date=${TAG}`;
  invalidateNikolausSettingsCache();
  assert.equal((await anfrage(t, NikolausFahrtLive, { query })).status, 401);
  assert.equal((await anfrage(t, NikolausFahrtLive, { query, rollen: ['x'] })).status, 403);
  assert.equal(
    (await anfrage(t, NikolausFahrtLive, { query: '?date=2026-12-24', rollen })).status,
    404
  );

  const { booking } = await insertBooking(`${TAG}T17:00`);
  let vorher = await stand(FAHRT_LIVE, TAG);
  const aendert = async (was: string, work: () => Promise<unknown>): Promise<void> => {
    await work();
    const jetzt = await stand(FAHRT_LIVE, TAG);
    assert.notEqual(jetzt, vorher, was);
    vorher = jetzt;
  };
  await aendert('Dispo', () => insertDispo(booking.id, TAG));
  await aendert('Besuch', () =>
    getDb().updateTable('nikolaus.dispo_visit').set({ visited_at: new Date() }).execute()
  );
  await aendert('Buchung', () =>
    getDb().updateTable('nikolaus.booking').set({ phone: '0999' }).execute()
  );
  await aendert('Teamname', () => setTeamName(TAG, 'A', 'Rentiere'));
  await insertBooking('2026-12-06T17:00');
  assert.equal(await stand(FAHRT_LIVE, TAG), vorher);

  const stream = leser(await anfrage(t, NikolausFahrtLive, { query, rollen }));
  assert.equal(await stream.naechstes(), `event: stand\ndata: "${vorher}"\n\n`);
  await getDb().updateTable('nikolaus.settings').set({ staff_active: false }).execute();
  invalidateNikolausSettingsCache();
  assert.equal(await stream.naechstes(), null, 'switched off');
  assert.equal((await anfrage(t, NikolausFahrtLive, { query, rollen })).status, 403);
});

dbTest('readers at the same version share one load, each with their own access', async (t) => {
  const { token, ansicht } = await anlegen(t, captureMails(t));
  const lesen = 'L'.repeat(43);
  await getDb()
    .updateTable('essen.planung')
    .set({ lese_token: lesen })
    .where('id', '=', ansicht.id)
    .execute();
  const frage = async (mit: string): Promise<PlanungAnsicht> =>
    (
      (await call(t, EssensplanungStand, 'GET', 'planung/stand', { token: mit, query: '?seit=x' }))
        .jsonBody as { ansicht: PlanungAnsicht }
    ).ansicht;
  const queries = recordQueries(t);
  const besitzerin = await frage(token);
  const alleine = queries.length;
  queries.length = 0;
  const [nochmal, leser] = await Promise.all([frage(token), frage(lesen)]);
  assert.ok(queries.length < alleine, `${queries.length} statt 2 × ${alleine} Abfragen`);
  assert.deepEqual(nochmal, besitzerin);
  assert.deepEqual(besitzerin, await ladeAnsicht(await ladeZugang(token)));
  assert.deepEqual(leser, await ladeAnsicht(await ladeZugang(lesen)));
  assert.equal(leser.links, null);
  assert.deepEqual(leser.mitglieder, []);

  // A change is never hidden by what was loaded before it
  await getDb()
    .updateTable('essen.planung')
    .set({ name: 'Neu', aenderung_seq: '77' })
    .where('id', '=', ansicht.id)
    .execute();
  assert.equal((await frage(lesen)).name, 'Neu');
});

dbTest('minutes shared between readers keep the lock of the one who asks', async () => {
  const kopf = { title: 'Runde', date: '2026-11-13', beginn: '19:30' };
  const id = await createEditorProtokoll(kopf, {}, 'a');
  await takeSperre(
    id,
    { token: TAB, aktiverPunkt: null, uebernehmen: false },
    { login: 'a@example.test', name: 'Anna' }
  );
  const [eigen, fremd] = await Promise.all([
    getEditorLive(id, 'x', TAB),
    getEditorLive(id, 'x', null),
  ]);
  assert.equal(eigen?.protokoll?.sperre?.mine, true);
  assert.equal(fremd?.protokoll?.sperre?.mine, false);
  await getDb().updateTable('protokoll.protokoll').set({ title: 'Neu' }).execute();
  assert.equal((await getEditorLive(id, 'x', null))?.protokoll?.title, 'Neu');
});

/** Changes the settings like another replica: the copy of this one stays as if just read. */
async function andereReplika(t: TestContext, work: () => Promise<unknown>): Promise<void> {
  const jetzt = Date.now();
  t.mock.method(Date, 'now', () => jetzt);
  invalidateNikolausSettingsCache();
  await getNikolausSettingsForRead();
  await work();
}

dbTest(
  'the routes loaded after a signal never come from an old copy of the settings',
  async (t) => {
    const rollen = ['team_leitende'];
    const query = `?date=${TAG}`;
    invalidateNikolausSettingsCache();
    const teams = async (): Promise<number> =>
      (
        (await anfrage(t, GetInternNikolausFahrtEndpoint, { query, rollen })).jsonBody as {
          teams: unknown[];
        }
      ).teams.length;
    assert.equal(await teams(), 2);
    const stream = leser(await anfrage(t, NikolausFahrtLive, { query, rollen }));
    await stream.naechstes();
    await andereReplika(t, async () => {
      await getDb().updateTable('nikolaus.day').set({ teams: 3 }).where('date', '=', TAG).execute();
      await getDb().updateTable('nikolaus.settings').set({ updated_by: 'x' }).execute();
    });
    assert.match((await stream.naechstes()) ?? '', /^event: stand/);
    assert.equal(await teams(), 3);
    await stream.schliesse();
  }
);

dbTest('a day taken out of the Nikolausdienst gives no more signals', async (t) => {
  const rollen = ['team_leitende'];
  const query = `?date=${TAG}`;
  invalidateNikolausSettingsCache();
  const stream = leser(await anfrage(t, NikolausFahrtLive, { query, rollen }));
  await stream.naechstes();
  await andereReplika(t, async () => {
    await getDb().deleteFrom('nikolaus.day').where('date', '=', TAG).execute();
    await getDb().updateTable('nikolaus.settings').set({ updated_by: 'x' }).execute();
  });
  assert.equal(await stream.naechstes(), null);
  // Nor does a new connection start with one, whatever this replica still remembers
  assert.equal((await anfrage(t, NikolausFahrtLive, { query, rollen })).status, 404);
});

/** Runs `work` once, right after the first statement whose text contains `teil` has read. */
function nachAbfrage(t: TestContext, teil: string, work: () => Promise<unknown>): void {
  const executor = getDb().getExecutor();
  const original = executor.executeQuery.bind(executor);
  let gelaufen = false;
  t.mock.method(executor, 'executeQuery', async (...args: Parameters<typeof original>) => {
    const result = await original(...args);
    if (!gelaufen && args[0].sql.includes(teil)) {
      gelaufen = true;
      await work();
    }
    return result;
  });
}

dbTest('a save between the reads of the live check keeps text and lock together', async (t) => {
  const kopf = { title: 'Alt', date: '2026-11-13', beginn: '19:30' };
  const id = await createEditorProtokoll(kopf, {}, 'a');
  const person = { login: 'a@example.test', name: 'Anna' };
  await takeSperre(id, { token: TAB, aktiverPunkt: 'p1', uebernehmen: false }, person);
  nachAbfrage(t, 'aktiver_punkt', () =>
    inTransaction(async (trx) => {
      await trx.updateTable('protokoll.protokoll').set({ title: 'Neu' }).execute();
      await trx.updateTable('protokoll.sperre').set({ aktiver_punkt: 'p2' }).execute();
    })
  );
  const live = await getEditorLive(id, 'x', null);
  assert.deepEqual([live?.protokoll?.title, live?.sperre?.aktiverPunkt], ['Neu', 'p2']);
});

dbTest('access taken away while a connection opens gives no first signal', async (t) => {
  const { token, ansicht } = await anlegen(t, captureMails(t));
  const lies = (quelle: LiveQuelle, vorher: () => Promise<unknown>): void => {
    const original = quelle.lies.bind(quelle);
    t.mock.method(quelle, 'lies', async (keys: readonly string[]) => {
      await vorher();
      return original(keys);
    });
  };
  lies(PLANUNG_LIVE, () =>
    getDb()
      .updateTable('essen.mitglied')
      .set({ entzogen_am: new Date() })
      .where('planung_id', '=', ansicht.id)
      .execute()
  );
  const planung = await call(t, EssensplanungLive, 'GET', 'planung/ereignisse', { token });
  assert.equal(planung.status, 404);
  assert.equal((planung.jsonBody as { code: string }).code, 'LINK_UNGUELTIG');

  invalidateNikolausSettingsCache();
  lies(FAHRT_LIVE, () => getDb().deleteFrom('nikolaus.day').where('date', '=', TAG).execute());
  const fahrt = await anfrage(t, NikolausFahrtLive, {
    query: `?date=${TAG}`,
    rollen: ['team_leitende'],
  });
  assert.equal(fahrt.status, 404);
  assert.equal(offeneLiveStreams(), 0);
});
