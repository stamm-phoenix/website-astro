import { createHash } from 'node:crypto';
import { plugin } from 'bun';
import { afterAll, beforeEach, expect, test } from 'bun:test';
import * as msal from '@azure/msal-node';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { CONFIG } from '../../api/lib/config';
import { routeAccess } from '../src/lib/server/access';
import { APP_CONFIG } from '../src/lib/server/config';
import { seal, unseal } from '../src/lib/server/sealed';
import { readSession } from '../src/lib/server/session';

const host = 'www.stamm-phoenix.de';
const origin = 'https://' + host;
const callback = '/.auth/login/aad/callback';
const secret = 'test-secret-test-secret-test-secret-1234';
const oldSecret = process.env.SESSION_SECRET;
const identity = {
  oid: '00000000-0000-0000-0000-000000000001',
  tid: APP_CONFIG.azure.tenantId,
  login: 'lea@stamm-phoenix.de',
};
let redeemed: msal.AuthorizationCodeRequest[] = [];
let overrides: Record<string, unknown> = {};
let removed = 0;

// Exercise the real PKCE generator, token checks and session codec. Only Entra and Graph are offline.
plugin({
  name: 'mobile-login',
  setup(build) {
    build.module('@azure/msal-node', () => ({
      loader: 'object',
      exports: {
        ...msal,
        ConfidentialClientApplication: class {
          async getAuthCodeUrl(request: msal.AuthorizationUrlRequest): Promise<string> {
            const url = new URL('https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize');
            for (const [key, value] of Object.entries(request))
              url.searchParams.set(key, String(value));
            return url.href;
          }
          async acquireTokenByCode(request: msal.AuthorizationCodeRequest): Promise<unknown> {
            redeemed.push(request);
            if (request.code === 'used') throw new Error('Rejected by Entra');
            return {
              accessToken: 'never-returned',
              account: {},
              idTokenClaims: {
                oid: identity.oid,
                tid: identity.tid,
                preferred_username: identity.login,
                nonce: request.nonce,
                ...overrides,
              },
            };
          }
          getTokenCache() {
            return { removeAccount: async () => removed++ };
          }
        },
      },
    }));
  },
});

const { GET, POST } = await import('../src/routes/[x+2e]auth/[...path]/+server');
const { clearRoleCache, teamRoles } = await import('../src/lib/server/principal');
const { mobileCallback } = await import('../src/lib/server/mobileLogin');

beforeEach(async () => {
  process.env.SESSION_SECRET = secret;
  redeemed = [];
  overrides = {};
  removed = 0;
  clearRoleCache();
  await teamRoles(identity, async () => [CONFIG.staff.teams.leitende.groupId]);
});

afterAll(() => {
  if (oldSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = oldSecret;
});

interface MobileStart {
  editorId: string;
  url: string;
  state: string;
  verifier: string;
}

async function post(
  endpoint: string,
  body: unknown,
  headers: Record<string, string> = {},
  base = origin
): Promise<Response> {
  const url = new URL('/.auth/mobile/' + endpoint, base);
  const request = new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'lw_session=ambient', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const result = await POST({ url, request } as RequestEvent);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.headers.has('access-control-allow-origin')).toBe(false);
  expect(result.headers.has('set-cookie')).toBe(false);
  return result;
}

async function start(): Promise<MobileStart> {
  const response = await post('start', {});
  expect(response.status).toBe(200);
  return (await response.json()) as MobileStart;
}

test('the mobile handoff keeps the verifier local and returns only a fresh sealed session', async () => {
  for (const path of ['/.auth/mobile/start', '/.auth/mobile/exchange'])
    expect(routeAccess('POST', path)).toBe('public');
  const { url, state, verifier, editorId } = await start();
  expect(editorId).toMatch(/^[a-f0-9-]{36}$/i);
  expect(url).not.toContain(editorId);
  expect((await start()).editorId).not.toBe(editorId);
  const params = new URL(url).searchParams;
  const nonce = params.get('nonce');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  expect(url).not.toContain(verifier);
  expect(params.get('redirectUri')).toBe(origin + callback);
  expect(params.get('prompt')).toBe('login');
  expect(params.get('codeChallengeMethod')).toBe('S256');
  expect(params.get('codeChallenge')).toBe(challenge);
  expect(params.get('state')).toBe(state);
  expect(unseal(state.slice('mobile.'.length), secret, 'mobile-login', host)).toEqual({
    nonce,
    challenge,
  });

  const code = 'x+y=1&state=spoof#fragment';
  const browser = new URL(callback, origin);
  browser.search = new URLSearchParams({
    code,
    state,
    redirect_uri: 'https://other.invalid',
  }).toString();
  const response = await GET({ url: browser } as RequestEvent);
  expect(response.status).toBe(302);
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  const target = new URL(response.headers.get('location')!);
  expect(target.protocol).toBe('de.stammphoenix.leitende:');
  expect(target.host).toBe('login');
  expect(Object.fromEntries(target.searchParams)).toEqual({ code, state });
  expect(redeemed).toHaveLength(0);

  const result = await post('exchange', { code, state, verifier });
  expect(result.status).toBe(200);
  const data = (await result.json()) as { session: string };
  expect(Object.keys(data)).toEqual(['session']);
  const cookies = { get: () => data.session } as unknown as Cookies;
  expect(readSession(cookies, host)).toEqual(identity);
  expect(readSession(cookies, 'stamm-phoenix.de')).toBeUndefined();
  expect(redeemed).toHaveLength(1);
  expect(redeemed[0]).toMatchObject({
    code,
    nonce,
    codeVerifier: verifier,
    redirectUri: origin + callback,
  });
  expect(removed).toBe(1);
});

test('wrong host, tampering, expiry and mixed attempts fail before redemption', async () => {
  const { state, verifier } = await start();
  const code = 'c';
  const otherHost = 'https://stamm-phoenix.de';
  const expired =
    'mobile.' +
    seal(
      { challenge: createHash('sha256').update(verifier).digest('base64url'), nonce: 'nonce' },
      secret,
      'mobile-login',
      host,
      -1
    );
  for (const wrong of [state + '.extra', state.slice(0, -2), expired, 'web-state']) {
    const result = await post('exchange', { state: wrong, verifier, code });
    expect(result.status).toBe(401);
  }
  expect((await post('exchange', { state, code, verifier: (await start()).verifier })).status).toBe(
    401
  );
  expect((await post('exchange', { state, code, verifier }, {}, otherHost)).status).toBe(401);
  expect(redeemed).toHaveLength(0);
  expect(mobileCallback(new URL(callback + '?state=web-state', origin))).toBeUndefined();
  expect(mobileCallback(new URL(callback + '?state=' + state, otherHost))?.status).toBe(400);
  const failure = mobileCallback(new URL(callback + '?error=detail&code=c&state=' + state, origin));
  const target = new URL(failure!.headers.get('location')!);
  expect(Object.fromEntries(target.searchParams)).toEqual({ state, error: 'login_failed' });
});

test('invalid authorizations and accounts without the staff role get no session', async () => {
  for (overrides of [
    { tid: 'foreign' },
    { nonce: 'wrong' },
    { preferred_username: CONFIG.staff.previewOnlyLogins[0] },
    { oid: '' },
  ]) {
    const { state, verifier } = await start();
    expect((await post('exchange', { state, verifier, code: 'c' })).status).toBe(401);
  }
  overrides = {};
  const { state, verifier } = await start();
  expect((await post('exchange', { state, verifier, code: 'used' })).status).toBe(401);
  clearRoleCache();
  await teamRoles(identity, async () => []);
  const denied = await post('exchange', { state, verifier, code: 'c' });
  expect(denied.status).toBe(403);
  expect(await denied.json()).toEqual({ error: 'login_failed' });
});

test('only strict JSON requests on registered HTTPS hosts without browser Origin are accepted', async () => {
  expect((await post('start', {}, { origin })).status).toBe(403);
  expect((await post('start', {}, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await post('start', {}, {}, 'https://unknown.invalid')).status).toBe(400);
  expect((await post('start', {}, {}, 'http://' + host)).status).toBe(400);
  expect((await post('start', { redirect_uri: 'https://other.invalid' })).status).toBe(400);
  expect((await post('start', '{')).status).toBe(400);
  expect((await post('exchange', { code: 'c' })).status).toBe(400);
  expect((await post('exchange', ' '.repeat(20_000))).status).toBe(413);
});
