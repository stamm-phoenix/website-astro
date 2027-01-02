import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { callbackUrl, isLoginRequest, loginCode, prepareLogin, staffUser, takeLogin, warmPreview } from './login';
import { bindSession, essensplanungRequest, request } from './api';

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
  setSystemTime();
  bindSession(null, null);
});

test('only wakes the PR health endpoint, without auth or blocking login on errors', async () => {
  const calls: [string, RequestInit | undefined][] = [];
  globalThis.fetch = async (url, options) => {
    calls.push([String(url), options]);
    throw new Error('offline');
  };
  await warmPreview();
  if (!Bun.env.PHOENIX_PREVIEW_PR) return expect(calls).toHaveLength(0);
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe(new URL('/healthz', callbackUrl).href);
  expect(calls[0][1]).toMatchObject({ credentials: 'omit' });
  expect(calls[0][1]?.body).toBeUndefined();
});

test('opens only Entra for this build and this pending login', () => {
  const params = new URLSearchParams({ redirect_uri: callbackUrl, state: 'current' });
  const url = 'https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize?' + params;
  const login = { url, state: 'current', verifier: 'local', editorId: 'draft' };
  expect(isLoginRequest(login)).toBe(true);
  expect(isLoginRequest({ ...login, url: url.replace('.com/', '.com.example.org/') })).toBe(false);
  expect(isLoginRequest({ ...login, url: url + '&redirect_uri=https://example.org/' })).toBe(false);
  expect(isLoginRequest({ ...login, url: url.replace('callback', 'callback2') })).toBe(false);
  expect(isLoginRequest({ ...login, state: 'other' })).toBe(false);
});

test('accepts a code once the callback and unique state match', () => {
  const base = callbackUrl + '?state=active';
  expect(loginCode(base + '&code=a%2Bb', 'active')).toBe('a+b');
  expect(loginCode('de.stammphoenix.leitende://login?state=active&code=x', 'active')).toBeNull();
  expect(loginCode(base + '&code=1', 'other')).toBeNull();
  expect(loginCode(base + '&state=active&code=x', 'active')).toBeNull();
  expect(loginCode(base.replace('login', 'login.example') + '&code=x', 'active')).toBeNull();
  expect(loginCode(base + '&code=1&code=2', 'active')).toBe('');
  expect(loginCode(base + '&code=1&error=1', 'active')).toBe('');
});

test('requires a staff membership', () => {
  expect(() => staffUser({ clientPrincipal: null })).toThrow();
  expect(() => staffUser({ clientPrincipal: { userRoles: ['team_admin'], userId: '1', userDetails: 'Lee' } })).toThrow();
});

test('separates planning tokens from staff sessions, rejects unrelated destinations', async () => {
  let expired = 0;
  let calls = 0;
  bindSession('test', () => expired++);
  globalThis.fetch = async (_, options) => {
    const headers = new Headers(options.headers);
    expect(headers.get('cookie')).toBe(calls === 1 ? null : 'lw_session=test');
    expect(headers.get('x-essensplanung-token')).toBe(calls === 1 ? 'plan' : null);
    calls++;
    if (calls === 1) return Response.json({ planungen: [{ token: 'plan' }] });
    return new Response(null, { status: 401 });
  };
  await expect(request('/api/intern/../logout')).rejects.toThrow();
  await expect(request('https://example.test/')).rejects.toThrow();
  await expect(essensplanungRequest('/api/intern/users', 'plan')).rejects.toThrow();
  await expect(essensplanungRequest('/api/essensplanung/planung', 'plan')).rejects.toThrow();
  expect(expired).toBe(0);
  await expect(request('/.auth/me')).rejects.toThrow();
  expect(expired).toBe(1);
  expect(calls).toBe(3);
});

test('a later session cannot receive an earlier account response', async () => {
  bindSession('first', null);
  globalThis.fetch = async () => {
    bindSession('second', null);
    return Response.json({ value: 'old' });
  };
  await expect(request('/api/intern/aktionen')).rejects.toThrow('Konto');
});

test('a PR build can only reach the preview of that PR', async () => {
  const { origin } = await import('./api');
  const pr = Bun.env.PHOENIX_PREVIEW_PR;
  const { previewNumber } = await import('../../../api/lib/preview-config');
  if (pr === undefined) expect(origin).toBe('https://www.stamm-phoenix.de');
  else expect(previewNumber(new URL(origin).host)).toBe(pr);
});

test('an open plan cannot write once the staff session or its grant is gone', async () => {
  for (const status of [200, 401, 403]) {
    const calls: string[] = [];
    bindSession('test', null);
    globalThis.fetch = async (url) => {
      calls.push(new URL(String(url)).pathname);
      return Response.json({ planungen: [{ token: 'different' }] }, { status });
    };
    await expect(essensplanungRequest('/api/essensplanung/planung/tage', 'old', {
      method: 'POST', body: { datum: '2027-01-01' },
    })).rejects.toThrow();
    expect(calls).toEqual(['/api/intern/essensplanung/meine']);
  }
});

test('hands out a prepared login once, and a fresh one after expiry or a failed attempt', async () => {
  let calls = 0;
  let offline = false;
  globalThis.fetch = async (url) => {
    expect(String(url)).toEndWith('/.auth/mobile/start');
    calls++;
    if (offline) throw new Error('offline');
    return Response.json({ url: '', state: String(calls), verifier: '', editorId: '' });
  };
  prepareLogin();
  expect((await takeLogin()).state).toBe('1');
  expect((await takeLogin()).state).toBe('2');

  prepareLogin();
  setSystemTime(Date.now() + 3 * 60_000);
  expect((await takeLogin()).state).toBe('4');

  offline = true;
  prepareLogin();
  offline = false;
  expect((await takeLogin()).state).toBe('6');
});
