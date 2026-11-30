import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import type { HttpResponseInit } from '@azure/functions';
import type { NikolausSettings } from '../../lib/nikolaus-config';
import { TEST_SETTINGS } from './nikolaus-settings';

/** Shared by the tests of the Steuerung. */
const PRINCIPAL = {
  identityProvider: 'aad',
  userId: 'test-staff',
  userDetails: 'staff@example.test',
  userRoles: ['authenticated', 'team_leitende'],
};

export const NOW = new Date('2026-11-01T12:00:00Z');

export function request(method: string, body?: unknown): HttpRequest {
  return new HttpRequest({
    url: 'http://localhost/api/intern/pflege/nikolaus-steuerung',
    method,
    headers: {
      'x-ms-client-principal': Buffer.from(JSON.stringify(PRINCIPAL)).toString('base64'),
    },
    body: body === undefined ? undefined : { string: JSON.stringify(body) },
  });
}

export function context(t: TestContext): InvocationContext {
  const result = new InvocationContext();
  t.mock.method(result, 'log', () => undefined);
  t.mock.method(result, 'warn', () => undefined);
  return result;
}

export function settings(patch: Partial<NikolausSettings> = {}): NikolausSettings {
  return structuredClone({ ...TEST_SETTINGS, ...patch });
}

/** Records the requested website builds instead of calling GitHub. */
export function captureRebuilds(t: TestContext): string[] {
  const areas: string[] = [];
  const previous = process.env.GITHUB_REBUILD_TOKEN;
  process.env.GITHUB_REBUILD_TOKEN = 'test-token';
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_REBUILD_TOKEN;
    else process.env.GITHUB_REBUILD_TOKEN = previous;
  });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    areas.push(
      (JSON.parse(String(init.body)) as { client_payload: { area: string } }).client_payload.area
    );
    return new Response(null, { status: 204 });
  });
  return areas;
}

export function body(response: HttpResponseInit): Record<string, unknown> {
  return response.jsonBody as Record<string, unknown>;
}
