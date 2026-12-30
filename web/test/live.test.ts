import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIVE_ABGELEHNT_MS,
  LIVE_BEGINN_MS,
  LIVE_STILLE_MS,
  leseEreignisse,
  liveVerbindung,
} from '../src/lib/live';
import { FakeClock, settle } from './fixtures/fake-clock';

/** A server whose streams the test writes by hand, and the page connected to it. */
function start(antwort?: () => Response) {
  const clock = new FakeClock();
  const anfragen: { url: string; init: RequestInit }[] = [];
  const streams: { sende(text: string): void; schliesse(): void }[] = [];
  const gemeldet: (string | null)[] = [];
  const status: boolean[] = [];
  let sichtbar = true;
  let wechsel = (): void => undefined;
  let halt: Promise<void> | undefined;
  const stoppe = liveVerbindung({
    endpoint: '/x/ereignisse',
    headers: { 'x-token': 'geheim' },
    clock,
    geaendert: async (stand) => {
      gemeldet.push(stand);
      await halt;
    },
    verbunden: (steht) => status.push(steht),
    sichtbarkeit: {
      sichtbar: () => sichtbar,
      beiWechsel: (callback) => {
        wechsel = callback;
        return () => (wechsel = () => undefined);
      },
    },
    fetch: async (url, init) => {
      anfragen.push({ url, init });
      if (antwort) return antwort();
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
          streams.push({
            sende: (text) => controller.enqueue(encoder.encode(text)),
            schliesse: () => controller.close(),
          });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    },
  });
  return {
    clock,
    anfragen,
    streams,
    gemeldet,
    status,
    stoppe,
    zeige: (jetzt: boolean) => {
      sichtbar = jetzt;
      wechsel();
    },
    halte: (promise: Promise<void>) => (halt = promise),
    sende: async (text: string) => {
      streams.at(-1)?.sende(text);
      await settle();
    },
  };
}

const stand = (version: string): string => `event: stand\ndata: "${version}"\n\n`;

test('events are read across chunks, the pulse is ignored', () => {
  const erster = leseEreignisse(': puls\n\nevent: stand\ndata: "1');
  assert.deepEqual(erster.ereignisse, []);
  assert.deepEqual(leseEreignisse(`${erster.rest}.2"\n\n`), {
    ereignisse: [{ name: 'stand', data: '"1.2"' }],
    rest: '',
  });
});

test('reports each version once and keeps the token out of the address', async () => {
  const t = start();
  await settle();
  assert.equal(t.anfragen[0].url, '/api/x/ereignisse');
  assert.equal((t.anfragen[0].init.headers as Record<string, string>)['x-token'], 'geheim');
  assert.equal(t.anfragen[0].init.redirect, 'manual');
  await t.sende(stand('1'));
  await t.sende(stand('1') + stand('2'));
  assert.deepEqual(t.gemeldet, ['1', '2']);
  assert.deepEqual(t.status, [true]);
  t.stoppe();
  await settle();
  assert.equal(t.anfragen[0].init.signal?.aborted, true);
  assert.deepEqual(t.clock.pending(), []);
});

test('changes during a run lead to one more run with the latest version', async () => {
  const t = start();
  await settle();
  let weiter = (): void => undefined;
  t.halte(new Promise((resolve) => (weiter = resolve)));
  await t.sende(stand('1'));
  await t.sende(stand('2') + stand('3'));
  assert.deepEqual(t.gemeldet, ['1']);
  weiter();
  await settle();
  assert.deepEqual(t.gemeldet, ['1', '3']);
  t.stoppe();
});

test('a planned end reconnects without falling back and without loading again', async () => {
  const t = start();
  await settle();
  await t.sende(stand('1'));
  await t.sende('event: ende\ndata: null\n\n');
  await t.clock.advance(1000);
  assert.equal(t.anfragen.length, 2);
  await t.sende(stand('1'));
  assert.deepEqual(t.gemeldet, ['1']);
  await t.sende(stand('2'));
  assert.deepEqual(t.gemeldet, ['1', '2']);
  assert.deepEqual(t.status, [true]);
  t.stoppe();
});

test('a lost connection falls back, returns and reports the version again', async () => {
  const t = start();
  await settle();
  await t.sende(stand('1'));
  t.streams[0].schliesse();
  await settle();
  assert.deepEqual(t.status, [true, false]);
  await t.clock.advance(2500);
  assert.equal(t.anfragen.length, 2);
  // The page may have missed something meanwhile, whatever the version says
  await t.sende(stand('1'));
  assert.deepEqual(t.gemeldet, ['1', '1']);
  assert.deepEqual(t.status, [true, false, true]);
  t.stoppe();
});

test('an answer held back by a proxy and a silent connection are given up', async () => {
  const t = start();
  await settle();
  await t.clock.advance(LIVE_BEGINN_MS);
  assert.equal(t.anfragen[0].init.signal?.aborted, true);
  assert.deepEqual(t.status, []);
  await t.clock.advance(2500);
  await t.sende(stand('1'));
  await t.clock.advance(LIVE_STILLE_MS - 1);
  await t.sende(': puls\n\n');
  await t.clock.advance(LIVE_STILLE_MS - 1);
  assert.deepEqual(t.status, [true]);
  await t.clock.advance(1);
  assert.deepEqual(t.status, [true, false]);
  t.stoppe();
});

for (const [name, antwort] of [
  ['a refusal', () => new Response(null, { status: 403 })],
  ['a server without live connections', () => new Response(null, { status: 204 })],
  ['another kind of answer', () => new Response('<html>')],
] as const) {
  test(`${name} is not tried again for minutes`, async () => {
    const t = start(antwort);
    await t.clock.advance(LIVE_ABGELEHNT_MS - 1);
    assert.equal(t.anfragen.length, 1);
    await t.clock.advance(1);
    assert.equal(t.anfragen.length, 2);
    t.stoppe();
  });
}

test('a full server is tried again with growing pauses', async () => {
  const t = start(() => new Response(null, { status: 503 }));
  await t.clock.advance(120_000);
  assert.ok(t.anfragen.length >= 4 && t.anfragen.length <= 6, String(t.anfragen.length));
  t.stoppe();
});

test('a page back online does not wait for the pause after a failure', async () => {
  const t = start();
  await settle();
  await t.sende(stand('1'));
  t.streams[0].schliesse();
  await settle();
  assert.equal(t.anfragen.length, 1);
  // `online` reports like a change of the visibility
  t.zeige(true);
  await settle();
  assert.equal(t.anfragen.length, 2);
  await t.sende(stand('1'));
  assert.deepEqual(t.gemeldet, ['1', '1']);
  t.stoppe();
});

test('a hidden page has no connection and connects at once when shown', async () => {
  const t = start();
  await settle();
  await t.sende(stand('1'));
  t.zeige(false);
  await settle();
  assert.equal(t.anfragen[0].init.signal?.aborted, true);
  assert.deepEqual(t.clock.pending(), []);
  t.zeige(true);
  await settle();
  assert.equal(t.anfragen.length, 2);
  assert.deepEqual(t.status, [true, false]);
  t.stoppe();
});
