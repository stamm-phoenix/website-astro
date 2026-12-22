import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as warte } from 'node:timers/promises';
import { CONFIG } from '../lib/config';
import { PostfachListeRoute, PostfachStartRoute } from '../endpoints/intern-postfach';
import { PostfachStatusRoute } from '../endpoints/intern-postfach-status';
import { STALE_HEADER, STALE_OK_HEADER } from '../lib/external-copy-headers';
import { postfachVerzeichnis, resetPostfachCaches, warmPostfaecher } from '../lib/postfach';
import { postfachGraph } from '../lib/postfach-graph-basis';
import type { PostfachAnsicht, PostfachStart } from '../lib/postfach-model';
import { iso, K1, K2, KONTAKT, LEA, message, request, setup } from './fixtures/postfach';

/**
 * How many requests the start page and the list send to Graph, and how many of them wait for one
 * another: a request belongs to the round after the last one answered before it was sent.
 */

const ALLE = {
  ...LEA,
  userRoles: ['authenticated', ...Object.values(CONFIG.staff.teams).map((team) => team.role)],
};

interface Zaehler {
  anfragen: number;
  runden: number;
}

/** Counts what really goes to Graph: a batch is one request, the reads inside it are none. */
function zaehle(t: TestContext): Zaehler {
  const zaehler: Zaehler = { anfragen: 0, runden: 0 };
  let beantwortet = 0;
  let imBatch = false;
  function gezaehlt<A extends unknown[], R>(ruf: (...args: A) => Promise<R>, batch = false) {
    return async (...args: A): Promise<R> => {
      if (imBatch) return ruf(...args);
      const runde = beantwortet + 1;
      zaehler.anfragen++;
      zaehler.runden = Math.max(zaehler.runden, runde);
      await warte(5);
      imBatch = batch;
      // The reads of the batch start synchronously, so nothing else runs meanwhile
      const antwort = ruf(...args);
      imBatch = false;
      const ergebnis = await antwort;
      beantwortet = Math.max(beantwortet, runde);
      return ergebnis;
    };
  }
  for (const name of ['get', 'next', 'post'] as const)
    t.mock.method(postfachGraph, name, gezaehlt(postfachGraph[name] as never));
  t.mock.method(postfachGraph, 'batch', gezaehlt(postfachGraph.batch, true));
  t.mock.method(postfachVerzeichnis, 'lesen', gezaehlt(postfachVerzeichnis.lesen));
  return zaehler;
}

/** A page of the Leitendenbereich: it can handle an outdated answer. */
function seite(url: string, params: Record<string, string>, wer: unknown = LEA) {
  const anfrage = request('GET', url, params, undefined, wer);
  anfrage.headers.set(STALE_OK_HEADER, '1');
  return anfrage;
}

const veraltet = (response: { headers?: unknown }): boolean =>
  new Headers(response.headers as HeadersInit).get(STALE_HEADER) === '1';

test('the start page asks Graph once per mailbox and team, all at the same time', async (t) => {
  const { context } = setup(t);
  const zaehler = zaehle(t);
  const start = (await PostfachStartRoute(request('GET', '', {}, undefined, ALLE), context))
    .jsonBody as PostfachStart;
  assert.deepEqual(
    start.postfaecher.map((postfach) => postfach.fehler),
    [false, false, false, false]
  );
  // Four mailboxes; the teams Leitende, Vorstand, Verein and Admin
  assert.deepEqual(zaehler, { anfragen: 8, runden: 1 });
});

test('the list asks Graph once for the mailbox and once for the people', async (t) => {
  const { context } = setup(t);
  const zaehler = zaehle(t);
  await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context);
  assert.deepEqual(zaehler, { anfragen: 2, runden: 1 });
});

test('only an inbox with more than 100 messages takes a second round', async (t) => {
  const { context, mocks } = setup(t);
  for (let i = 0; i < 120; i++)
    mocks.postfach.push(
      message(`AAkALgx${1_000_000 + i}`, `AAQkAGviele${1000 + i}=`, 10 + i, {
        parentFolderId: 'FOLDER-INBOX',
      }),
      message(`AAkALgy${1_000_000 + i}`, `AAQkAGarchiv${1000 + i}=`, 10 + i, {
        parentFolderId: 'FOLDER-ARCHIV',
      })
    );
  const zaehler = zaehle(t);
  const ansicht = (await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context))
    .jsonBody as PostfachAnsicht;
  assert.equal(ansicht.begrenzt, true);
  assert.deepEqual(zaehler, { anfragen: 3, runden: 2 });
});

test('a refused batch is read one by one, a slow Graph is not asked twice', async (t) => {
  const { context } = setup(t);
  t.mock.method(console, 'error', () => undefined);
  const einzeln = t.mock.method(postfachGraph, 'get', postfachGraph.get);
  let fehler: Error = Object.assign(new Error('Bad request'), { statusCode: 400 });
  t.mock.method(postfachGraph, 'batch', async () => {
    throw fehler;
  });
  const liste = (): Promise<{ status?: number; jsonBody?: unknown }> =>
    PostfachListeRoute(request('GET', '?frisch=1', KONTAKT), context);
  const antwort = await liste();
  assert.equal(antwort.status, 200);
  assert.ok((antwort.jsonBody as PostfachAnsicht).konversationen.length > 0);
  const gelesen = einzeln.mock.callCount();
  assert.ok(gelesen > 0);

  fehler = new DOMException('Zeit abgelaufen', 'TimeoutError');
  assert.equal((await liste()).status, 500);
  assert.equal(einzeln.mock.callCount(), gelesen);
});

test('what Graph throttles inside the batch is asked again on its own', async (t) => {
  const { context } = setup(t);
  const batch = postfachGraph.batch;
  t.mock.method(postfachGraph, 'batch', async (anfragen: Parameters<typeof batch>[0]) =>
    (await batch(anfragen)).map((antwort, index) =>
      index === 0 ? { status: 429, body: { error: {} } } : antwort
    )
  );
  const ansicht = (await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context))
    .jsonBody as PostfachAnsicht;
  assert.deepEqual(
    ansicht.konversationen.map((zeile) => zeile.id),
    [K2, K1]
  );
});

test('a page after a pause gets the last list at once, everyone else waits for Graph', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { context, mocks } = setup(t);
  await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context);
  t.mock.timers.tick(20 * 60_000);
  Object.assign(mocks.postfach[0], { subject: 'Neuer Betreff' });
  const betreff = (response: { jsonBody?: unknown }): string | undefined =>
    (response.jsonBody as PostfachAnsicht).konversationen.find((zeile) => zeile.id === K1)?.betreff;
  const sofort = await PostfachListeRoute(seite('/kontakt', KONTAKT), context);
  assert.equal(veraltet(sofort), true);
  assert.equal(betreff(sofort), 'Betreff AAkALgm1000000');
  const danach = await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context);
  assert.equal(veraltet(danach), false);
  assert.equal(betreff(danach), 'Neuer Betreff');
});

test('„Neu laden“ reads Graph, also while the copy is fresh', async (t) => {
  const { context, mocks } = setup(t);
  await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context);
  mocks.postfach.push(message('AAkALgm9000000', K1, 0.1, { parentFolderId: 'FOLDER-INBOX' }));
  const response = await PostfachListeRoute(seite('/kontakt?frisch=1', KONTAKT), context);
  assert.equal(veraltet(response), false);
  const [erste] = (response.jsonBody as PostfachAnsicht).konversationen;
  assert.equal(erste.id, K1);
});

test('after a change neither the copy nor a read that started before it shows', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { context, mocks } = setup(t);
  await PostfachListeRoute(request('GET', '/kontakt', KONTAKT), context);
  t.mock.timers.tick(5 * 60_000);
  // A read that has the old mailbox already, but answers only after the change
  const batch = postfachGraph.batch;
  let antworten = (): void => undefined;
  const gehalten = t.mock.method(
    postfachGraph,
    'batch',
    async (anfragen: Parameters<typeof batch>[0]) => {
      const antwort = await batch(anfragen);
      await new Promise<void>((resolve) => (antworten = resolve));
      return antwort;
    }
  );
  assert.equal(veraltet(await PostfachListeRoute(seite('/kontakt', KONTAKT), context)), true);
  await warte(5);
  gehalten.mock.restore();
  t.mock.method(postfachGraph, 'batch', batch);
  const geaendert = await PostfachStatusRoute(
    request('PUT', '/kontakt/status', KONTAKT, {
      konversation: K1,
      status: 'erledigt',
      vorher: 'neu',
      bis: iso(1),
    }),
    context
  );
  assert.equal(geaendert.status, 200);
  assert.ok(mocks.moves.length > 0);
  antworten();
  await warte(5);
  for (const anfrage of [seite('/kontakt', KONTAKT), request('GET', '/kontakt', KONTAKT)]) {
    const response = await PostfachListeRoute(anfrage, context);
    assert.equal(veraltet(response), false);
    const k1 = (response.jsonBody as PostfachAnsicht).konversationen.find((z) => z.id === K1);
    assert.equal(k1?.status, 'erledigt');
  }
});

test('a kept mailbox stays refused to those who may not see it', async (t) => {
  const { context } = setup(t);
  const vorstand = { postfach: 'vorstand' };
  const erlaubt = await PostfachListeRoute(
    request('GET', '/vorstand', vorstand, undefined, ALLE),
    context
  );
  assert.equal(erlaubt.status, 200);
  const fremd = await PostfachListeRoute(seite('/vorstand', vorstand), context);
  assert.equal(fremd.status, 403);
});

test('opening a page starts only the reads of the mailboxes the person sees', async (t) => {
  const { context } = setup(t);
  const zaehler = zaehle(t);
  warmPostfaecher(LEA);
  await PostfachStartRoute(request('GET', '', {}), context);
  // The request joins the reads already on their way
  assert.deepEqual(zaehler, { anfragen: 2, runden: 1 });
  resetPostfachCaches();
});
