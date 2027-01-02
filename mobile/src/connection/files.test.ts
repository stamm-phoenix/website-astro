import { afterEach, expect, test } from 'bun:test';
import { ApiError, bindSession, fileBytes, sendBytes } from './api';

const originalFetch = globalThis.fetch;
const path = '/api/intern/datei';
const bytes = Uint8Array.of(0, 128, 255);
afterEach(() => {
  globalThis.fetch = originalFetch;
  bindSession(null, null);
});

test('only sends raw file bytes to internal destinations', async () => {
  bindSession('demo', null);
  let calls = 0;
  globalThis.fetch = async (_, options) => {
    calls++;
    expect(options?.headers).toMatchObject({ 'Content-Type': 'application/pdf', 'If-Match': 'v1' });
    expect(options?.method).toBe('POST');
    expect(options?.body).toEqual(bytes);
    return Response.json({ id: 42 });
  };
  for (const invalid of ['https://example.org/', '/.auth/me', '/api/intern/%2e%2e/datei']) {
    await expect(sendBytes(invalid, 'POST', bytes, 'application/pdf')).rejects.toThrow('Dateipfad');
  }
  expect(await sendBytes(path, 'POST', bytes, 'application/pdf', 'v1')).toEqual({ id: 42 });
  expect(calls).toBe(1);
});

test('discards a file when the account changes during download', async () => {
  bindSession('demo', null);
  globalThis.fetch = async () => {
    const response = new Response(bytes);
    response.arrayBuffer = async () => {
      bindSession('other', null);
      return bytes.buffer;
    };
    return response;
  };
  await expect(fileBytes(path)).rejects.toThrow('Konto');
});

test('exposes structured conflict codes without showing server messages', async () => {
  bindSession('demo', null);
  globalThis.fetch = async () => Response.json({ code: 'EXISTS', message: 'private' }, { status: 409 });
  const result = await sendBytes<void>(path, 'PUT', bytes, 'application/pdf').catch((error: unknown) => error);
  expect(result).toBeInstanceOf(ApiError);
  expect(result).toMatchObject({ code: 'EXISTS', message: 'Dieser Eintrag wurde geändert. Bitte lade ihn neu.' });
});
