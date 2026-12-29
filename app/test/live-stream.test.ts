import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getRequest, setResponse } from '@sveltejs/kit/node';
import { afterAll, expect, test } from 'bun:test';
import { beendeLiveStreams, liveAntwort, offeneLiveStreams } from '../../api/lib/live-stream';
import { liveVerbindung } from '../../web/src/lib/live';
import { toResponse } from '../src/lib/server/functions/router';
import type { HttpResponseInit } from '../src/lib/server/functions/types';

/** The live connections over real HTTP, through the same adapter code as in the container. */

let version = '1';
const quelle = {
  name: 'http',
  intervalMs: 10,
  lies: async () => new Map([['1', version]]),
};

const server = createServer((req, res) => {
  void (async () => {
    await getRequest({ request: req, base: 'http://localhost' });
    const init = await liveAntwort({ quelle, key: '1', darf: async () => true });
    await setResponse(res, toResponse(init as HttpResponseInit));
  })();
}).listen(0, '127.0.0.1');
afterAll(() => server.close());

async function adresse(): Promise<string> {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function bis(erfuellt: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !erfuellt(); i++) await Bun.sleep(20);
  expect(erfuellt()).toBe(true);
}

test('events arrive one by one and a closed page frees its connection', async () => {
  const controller = new AbortController();
  const response = await fetch(await adresse(), { signal: controller.signal });
  expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
  const reader = response.body!.getReader();
  const read = async (): Promise<string> => new TextDecoder().decode((await reader.read()).value);
  expect(await read()).toBe('event: stand\ndata: "1"\n\n');
  expect(offeneLiveStreams()).toBe(1);
  version = '2';
  expect(await read()).toBe('event: stand\ndata: "2"\n\n');
  controller.abort();
  await bis(() => offeneLiveStreams() === 0);
});

test('the page stays connected across a stop of the server', async () => {
  const gemeldet: (string | null)[] = [];
  const status: boolean[] = [];
  const basis = await adresse();
  version = '3';
  const stoppe = liveVerbindung({
    endpoint: '/',
    geaendert: (stand) => void gemeldet.push(stand),
    verbunden: (steht) => status.push(steht),
    sichtbarkeit: { sichtbar: () => true, beiWechsel: () => () => undefined },
    fetch: (url, init) => fetch(basis + url, init),
  });
  await bis(() => gemeldet.length === 1);
  beendeLiveStreams();
  // Changed while nobody is connected
  version = '4';
  await bis(() => gemeldet.length === 2);
  expect(gemeldet).toEqual(['3', '4']);
  expect(status).toEqual([true]);
  stoppe();
  await bis(() => offeneLiveStreams() === 0);
});
