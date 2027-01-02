import { afterEach, expect, test } from 'bun:test';
import { bindSession } from '../../connection/api';
import { downloadUploadAction } from './documentUpload';
import { protocols } from './protocols';
import { downloads } from './public-content';

const originalFetch = globalThis.fetch;
const path = '/api/intern/pflege/downloads/upload';
const file = { name: 'Packliste.pdf', bytes: Uint8Array.of(1, 2, 3, 4, 5) };

afterEach(() => {
  globalThis.fetch = originalFetch;
  bindSession(null, null);
});

test('Downloads bieten Hochladen an und speichern bei abgebrochener Auswahl nichts', async () => {
  bindSession('test-session', null);
  globalThis.fetch = (async (_input, options) => {
    expect(options?.method).toBe('GET');
    return Response.json([]);
  }) as typeof fetch;
  expect((await downloads()).actions?.[0]?.label).toBe('Datei hochladen');
  expect(await downloadUploadAction(downloads, async () => null).run({})).toBe('Hochladen abgebrochen.');
});

test('Downloads senden nummerierte Teile und verwenden sie nach bestätigtem Ersetzen erneut', async () => {
  bindSession('test-session', null);
  const requests: unknown[] = [];
  globalThis.fetch = (async (input, options) => {
    const url = new URL(String(input)).pathname;
    if (options?.method === 'PUT') {
      expect(new Headers(options.headers).get('Content-Type')).toBe('application/octet-stream');
      requests.push(['PUT', url, Array.from(options.body as Uint8Array)]);
      return new Response(null, { status: 204 });
    }
    const body = JSON.parse(String(options?.body));
    requests.push(['POST', url, body]);
    if (url === path) return Response.json({ uploadId: 'staged', partSize: 2 });
    if (!body.replace) return Response.json({ code: 'EXISTS' }, { status: 409 });
    return Response.json({ id: 'existing' }, { status: 201 });
  }) as typeof fetch;

  const result = await downloadUploadAction(downloads, async () => file).run({});
  const metadata = { fileName: file.name, size: 5, replace: false };
  expect(requests).toEqual([
    ['POST', path, metadata],
    ['PUT', `${path}/staged/0`, [1, 2]],
    ['PUT', `${path}/staged/1`, [3, 4]],
    ['PUT', `${path}/staged/2`, [5]],
    ['POST', `${path}/staged`, metadata],
  ]);
  if (typeof result === 'string') throw new Error('Bestätigung zum Ersetzen fehlt.');
  expect(result.actions?.[0]?.confirm).toContain(file.name);
  expect(await result.actions?.[0]?.run({})).toMatch(/ersetzt/);
  expect(requests.slice(5)).toEqual([
    ['POST', `${path}/staged`, { ...metadata, replace: true }],
  ]);
});

test('Das Dateiarchiv bietet die Word-Vorlage an, wenn die Ablage konfiguriert ist', async () => {
  bindSession('test-session', null);
  const writes: unknown[] = [];
  let configured = false;
  globalThis.fetch = (async (input, options) => {
    const url = new URL(String(input)).pathname;
    if (url === '/api/intern/protokoll-editor') {
      return Response.json({ today: '2027-01-02', protokolle: [] });
    }
    expect(url).toBe('/api/intern/pflege/protokolle');
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return Response.json({ id: 'new', webUrl: '' }, { status: 201 });
    }
    return Response.json({ configured, defaultTitle: 'Leitendenrunde', items: [] });
  }) as typeof fetch;
  const overview = await protocols();
  const archive = overview.rows.find(({ title }) => title === 'Dateiarchiv')?.open;
  expect((await archive?.())?.actions).toEqual([]);
  configured = true;
  const create = (await archive?.())?.actions?.[0];
  expect(create?.label).toBe('Word-Datei anlegen');
  expect(create?.fields?.map(({ initial }) => initial)).toEqual(['Leitendenrunde', '2027-01-02']);
  await create?.run({ title: '  Leitendenrunde  ', date: '2027-01-02' });
  expect(writes).toEqual([{ title: 'Leitendenrunde', date: '2027-01-02' }]);
});
