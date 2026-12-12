import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import sharp from 'sharp';
import { HttpRequest, InvocationContext, type HttpResponseInit } from '@azure/functions';
import * as blobStorage from '../../lib/blob-storage';
import * as taskDirectory from '../../lib/task-directory';
import {
  ReisePersonen,
  ReiseTagebuchItem,
  ReiseTagebuecher,
} from '../../endpoints/intern-reisetagebuch';
import { ReiseBeitraege, ReiseFotos } from '../../endpoints/intern-reisetagebuch-beitraege';
import type { ReiseFoto, ReiseTagebuch } from '../../lib/reisetagebuch-model';

/** Shared helpers of the tests of the Reisetagebuch: logins, requests, storage in memory. */

export const ANNA = 'anna@example.test';
export const BEN = 'ben@example.test';
export const CARLA = 'carla@example.test';

export type Handler = (
  request: HttpRequest,
  context: InvocationContext
) => Promise<HttpResponseInit>;

export function principal(login: string) {
  return {
    identityProvider: 'aad',
    userId: login,
    userDetails: login,
    userRoles: ['authenticated', 'team_leitende'],
    claims: [{ typ: 'name', val: login.split('@')[0] }],
  };
}

export interface Call {
  login: string;
  method: string;
  params?: Record<string, string>;
  body?: unknown;
  query?: string;
  etag?: string;
}

export async function call(handler: Handler, options: Call): Promise<HttpResponseInit> {
  const binary = options.body instanceof Uint8Array;
  const headers: Record<string, string> = {
    'content-type': binary ? 'image/jpeg' : 'application/json',
    'x-ms-client-principal': Buffer.from(JSON.stringify(principal(options.login))).toString(
      'base64'
    ),
  };
  if (options.etag) headers['if-match'] = options.etag;
  const context = new InvocationContext({ functionName: 'reisetagebuch-test' });
  return handler(
    new HttpRequest({
      url: `http://localhost/api/intern/reisetagebuch${options.query ?? ''}`,
      method: options.method,
      headers,
      params: options.params ?? {},
      body:
        options.body === undefined
          ? undefined
          : binary
            ? { bytes: options.body as Uint8Array }
            : { string: JSON.stringify(options.body) },
    }),
    context
  );
}

export function setup(t: TestContext): Map<string, Buffer> {
  const blobs = new Map<string, Buffer>();
  t.mock.method(blobStorage, 'putBlob', async (name: string, bytes: Uint8Array) => {
    blobs.set(name, Buffer.from(bytes));
  });
  t.mock.method(blobStorage, 'getBlob', async (name: string) => blobs.get(name));
  t.mock.method(blobStorage, 'deleteBlob', async (name: string) => {
    blobs.delete(name);
  });
  t.mock.method(blobStorage, 'deleteBlobs', async (prefix: string) => {
    let count = 0;
    for (const name of [...blobs.keys()]) {
      if (name.startsWith(prefix)) {
        blobs.delete(name);
        count++;
      }
    }
    return count;
  });
  t.mock.method(taskDirectory, 'getTaskDirectoryUsers', async () => [
    { login: ANNA, name: 'Anna Autorin', givenName: 'Anna' },
    // Named like their login, as tests without the directory would show them
    { login: BEN, name: 'ben', givenName: 'Ben' },
    { login: CARLA, name: 'carla', givenName: 'Carla' },
  ]);
  t.mock.method(console, 'warn', () => undefined);
  return blobs;
}

export async function jpeg(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2f6b3a' } })
      .jpeg()
      .toBuffer()
  );
}

export async function neuesTagebuch(login = ANNA): Promise<number> {
  const response = await call(ReiseTagebuecher, {
    login,
    method: 'POST',
    body: { titel: 'Schweden' },
  });
  assert.equal(response.status, 201);
  return (response.jsonBody as { id: number }).id;
}

export async function lade(id: number, login: string): Promise<HttpResponseInit> {
  return call(ReiseTagebuchItem, { login, method: 'GET', params: { id: String(id) } });
}

export async function tagebuch(id: number, login = ANNA): Promise<ReiseTagebuch> {
  const response = await lade(id, login);
  assert.equal(response.status, 200);
  return response.jsonBody as ReiseTagebuch;
}

export async function einladen(id: number, login: string, rolle: string, actor = ANNA) {
  return call(ReisePersonen, {
    login: actor,
    method: 'POST',
    params: { id: String(id) },
    body: { login, name: login.split('@')[0], rolle },
  });
}

export async function hochladen(id: number, login = ANNA, query = ''): Promise<ReiseFoto> {
  const response = await call(ReiseFotos, {
    login,
    method: 'POST',
    params: { id: String(id) },
    body: await jpeg(),
    query: `/${id}/fotos${query}`,
  });
  assert.equal(response.status, 201, JSON.stringify(response.jsonBody));
  return response.jsonBody as ReiseFoto;
}

export async function beitrag(id: number, fotos: number[], login = ANNA, datum = '2026-07-24') {
  return call(ReiseBeitraege, {
    login,
    method: 'POST',
    params: { id: String(id) },
    body: { datum, titel: 'Tag', text: 'Text', fotos },
  });
}
