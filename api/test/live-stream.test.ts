import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import type { TestContext } from 'node:test';
import {
  LIVE_GRENZEN,
  LIVE_ZEITEN,
  beendeLiveStreams,
  liveAntwort,
  offeneLiveStreams,
} from '../lib/live-stream';
import type { LiveQuelle } from '../lib/live-verteiler';

// The timers of the live connections never keep a process running; a server does that itself
const wach = setInterval(() => undefined, 1000);
after(() => clearInterval(wach));

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A source in memory that counts its reads. */
function quelle(name: string) {
  const staende = new Map([
    ['1', 'a'],
    ['2', 'x'],
  ]);
  const gelesen: string[][] = [];
  const zustand = { fehler: false };
  const lies: LiveQuelle = {
    name,
    intervalMs: 10,
    lies: async (keys) => {
      gelesen.push([...keys]);
      if (zustand.fehler) throw new Error('database');
      return new Map([...staende].filter(([key]) => keys.includes(key)));
    },
  };
  return { quelle: lies, staende, gelesen, zustand };
}

async function oeffne(q: LiveQuelle, key = '1', darf = async (): Promise<boolean> => true) {
  const response = await liveAntwort({ quelle: q, key, darf });
  assert.equal(response.status, 200);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  return {
    headers: new Headers(response.headers),
    naechstes: async (): Promise<string | null> => {
      const { done, value } = await reader.read();
      return done ? null : decoder.decode(value);
    },
    schliesse: () => reader.cancel(),
  };
}

const stand = (version: string | null): string =>
  `event: stand\ndata: ${JSON.stringify(version)}\n\n`;

function zeiten(t: TestContext, werte: Partial<typeof LIVE_ZEITEN>): void {
  const vorher = { ...LIVE_ZEITEN };
  Object.assign(LIVE_ZEITEN, werte);
  t.after(() => Object.assign(LIVE_ZEITEN, vorher));
}

test('sends the version at once and after each change, reading once for everyone', async () => {
  const { quelle: q, staende, gelesen } = quelle('gemeinsam');
  const streams = await Promise.all([oeffne(q), oeffne(q), oeffne(q, '2')]);
  assert.match(streams[0].headers.get('content-type') ?? '', /^text\/event-stream/);
  assert.equal(streams[0].headers.get('cache-control'), 'no-store, no-transform');
  assert.deepEqual(await Promise.all(streams.map((s) => s.naechstes())), [
    stand('a'),
    stand('a'),
    stand('x'),
  ]);
  gelesen.length = 0;
  await pause(100);
  // One read for all three, never more than the interval allows
  assert.ok(gelesen.length > 0 && gelesen.length <= 10, String(gelesen.length));
  assert.deepEqual(gelesen[0], ['1', '2']);
  staende.set('1', 'b');
  assert.deepEqual(await Promise.all([streams[0].naechstes(), streams[1].naechstes()]), [
    stand('b'),
    stand('b'),
  ]);
  staende.delete('2');
  assert.equal(await streams[2].naechstes(), stand(null));
  await Promise.all(streams.map((s) => s.schliesse()));
  assert.equal(offeneLiveStreams(), 0);
  await pause(20);
  gelesen.length = 0;
  await pause(50);
  assert.equal(gelesen.length, 0, 'nobody watches, nobody reads');
});

test('ends without a word once the access is gone, before a change and at a pulse', async (t) => {
  const { quelle: q, staende } = quelle('zugriff');
  let erlaubt = true;
  const beiAenderung = await oeffne(q, '1', async () => erlaubt);
  await beiAenderung.naechstes();
  erlaubt = false;
  staende.set('1', 'geheim');
  assert.equal(await beiAenderung.naechstes(), null);

  zeiten(t, { pulsMs: 20 });
  erlaubt = true;
  const beiPuls = await oeffne(q, '1', async () => {
    if (!erlaubt) throw new Error('revoked');
    return true;
  });
  await beiPuls.naechstes();
  assert.equal(await beiPuls.naechstes(), ': puls\n\n');
  erlaubt = false;
  let text = await beiPuls.naechstes();
  while (text === ': puls\n\n') text = await beiPuls.naechstes();
  assert.equal(text, null);
  assert.equal(offeneLiveStreams(), 0);
});

test('says goodbye at the end of its time and before the server stops', async (t) => {
  const { quelle: q } = quelle('ende');
  const ende = 'event: ende\ndata: null\n\n';
  const beiStopp = await oeffne(q);
  await beiStopp.naechstes();
  beendeLiveStreams();
  assert.equal(await beiStopp.naechstes(), ende);
  assert.equal(await beiStopp.naechstes(), null);

  zeiten(t, { dauerMs: 20, streuungMs: 0 });
  const beiFrist = await oeffne(q);
  await beiFrist.naechstes();
  assert.equal(await beiFrist.naechstes(), ende);
  assert.equal(await beiFrist.naechstes(), null);
  assert.equal(offeneLiveStreams(), 0);
});

test('a database that stops answering ends the connections, so the pages ask themselves', async () => {
  const { quelle: q, zustand, gelesen } = quelle('gestoert');
  const stream = await oeffne(q);
  await stream.naechstes();
  gelesen.length = 0;
  zustand.fehler = true;
  assert.equal(await stream.naechstes(), null);
  assert.equal(gelesen.length, 3);
});

test('refuses connections above the limits', async (t) => {
  const vorher = { ...LIVE_GRENZEN };
  t.after(() => Object.assign(LIVE_GRENZEN, vorher));
  Object.assign(LIVE_GRENZEN, { proReplika: 3, proEintrag: 2 });
  const { quelle: q } = quelle('voll');
  const darf = async (): Promise<boolean> => true;
  const offen = [await oeffne(q), await oeffne(q)];
  assert.equal((await liveAntwort({ quelle: q, key: '1', darf })).status, 503);
  offen.push(await oeffne(q, '2'));
  assert.equal((await liveAntwort({ quelle: q, key: '2', darf })).status, 503);
  await Promise.all(offen.map((s) => s.schliesse()));
  assert.equal(offeneLiveStreams(), 0);
});

test('access lost while the first version is read gives no signal at all', async () => {
  const { quelle: q, staende } = quelle('aufbau');
  let erlaubt = true;
  const lies = q.lies.bind(q);
  q.lies = async (keys) => {
    // Taken away together with a change, which this read already sees
    erlaubt = false;
    staende.set('1', 'geheim');
    return lies(keys);
  };
  const response = await liveAntwort({ quelle: q, key: '1', darf: async () => erlaubt });
  assert.equal(response.status, 404);
  assert.equal(response.body, undefined);
  assert.equal(JSON.stringify(response).includes('geheim'), false);
  await assert.rejects(
    liveAntwort({ quelle: q, key: '1', darf: () => Promise.reject(new Error('link')) }),
    /link/
  );
  assert.equal(offeneLiveStreams(), 0);
});
