import { afterEach, expect, test } from 'bun:test';
import { loginCode, staffUser } from './login';
import { bindSession, essensplanungRequest, request } from './api';

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
  bindSession(null, null);
});

test('accepts a code once the callback and unique state match', () => {
  const base = 'de.stammphoenix.leitende://login?state=active';
  expect(loginCode(base + '&code=a%2Bb', 'active')).toBe('a+b');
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
