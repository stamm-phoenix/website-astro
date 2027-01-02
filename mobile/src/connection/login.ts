import { origin } from './api';
import server from '../modules/generated/server.json';

export interface Login {
  editorId: string;
  url: string;
  verifier: string;
  state: string;
}

export interface User {
  name: string;
  login: string;
  roles: string[];
  userId: string;
}

export interface Identity {
  clientPrincipal: {
    userId: string;
    userDetails: string;
    userRoles: string[];
    claims?: { typ: string; val: string }[];
  } | null;
}

export function staffUser({ clientPrincipal: person }: Identity): User {
  if (!person?.userId || !person.userRoles.includes('team_leitende')) {
    throw new Error('Dieses Konto hat keinen Zugang zum Leitendenbereich.');
  }
  return {
    name: person.claims?.find(({ typ }) => typ === 'name')?.val || person.userDetails,
    userId: person.userId, roles: person.userRoles, login: person.userDetails,
  };
}

export const callbackUrl = origin + '/.auth/login/aad/callback';

/** PR containers scale to zero. Wake ours without starting an authentication attempt. */
export async function warmPreview(): Promise<void> {
  if (!server.pr) return;
  await fetch(origin + '/healthz', {
    credentials: 'omit', signal: AbortSignal.timeout(30000),
  }).catch(() => undefined);
}

export function isLoginRequest(login: Login): boolean {
  if (!login.state || !login.verifier || !login.url.startsWith('https://login.microsoftonline.com/')) return false;
  const { searchParams } = new URL(login.url);
  return searchParams.getAll('redirect_uri').length === 1 && searchParams.get('redirect_uri') === callbackUrl &&
    searchParams.getAll('state').length === 1 && searchParams.get('state') === login.state;
}

export function loginCode(link: string, state: string): string | null {
  if (!state || !link.startsWith(callbackUrl + '?')) return null;
  const query = new URL(link).searchParams;
  if (query.getAll('state').length !== 1 || query.get('state') !== state) return null;
  if (query.has('error') || query.getAll('code').length !== 1) return '';
  return query.get('code') ?? '';
}

export async function authenticate<T>(
  step: 'start' | 'exchange', body: object, timeout = step === 'start' ? 90000 : 30000,
): Promise<T> {
  const response = await fetch(origin + '/.auth/mobile/' + step, {
    method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  if (response.status === 403) throw new Error('Dieses Konto hat keinen Zugang zum Leitendenbereich.');
  if (!response.ok || response.redirected) throw new Error('Die Anmeldung ist gerade nicht verfügbar.');
  return await response.json() as T;
}

// The server accepts a login for ten minutes. Most of that has to remain for the password and MFA.
const preparedLifetime = 2 * 60_000;
let prepared: { at: number; login: Promise<Login | null> } | null = null;

/** Fetches the address of the login page ahead of the tap. Microsoft is only contacted once it opens. */
export function prepareLogin(): void {
  prepared = { at: Date.now(), login: authenticate<Login>('start', {}, 10000).catch(() => null) };
}

/** Each prepared login is handed out once, so its state and verifier never serve two attempts. */
export async function takeLogin(): Promise<Login> {
  const ready = prepared;
  prepared = null;
  if (ready && Date.now() - ready.at < preparedLifetime) {
    const login = await ready.login;
    if (login) return login;
  }
  return authenticate<Login>('start', {});
}
