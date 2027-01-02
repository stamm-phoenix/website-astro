/**
 * Login with Microsoft Entra (authorization code flow with PKCE) under the same addresses as
 * the login of Static Web Apps (`/.auth/login/aad`, `/.auth/logout`, `/.auth/me`), so the
 * components of website-astro work unchanged. The app proves itself with its Managed Identity
 * (`getClientAssertion`), not with a secret.
 */
import { ConfidentialClientApplication, CryptoProvider } from '@azure/msal-node';
import type { AuthenticationResult, AuthorizationCodeRequest } from '@azure/msal-node';
import { error, redirect } from '@sveltejs/kit';
import type { Cookies } from '@sveltejs/kit';
import { z } from 'zod';
import { CONFIG } from '../../../../api/lib/config';
import { IS_PR_PREVIEW } from '../../../../api/lib/runtime-deployment';
import { APP_CONFIG } from './config';
import { env } from './env';
import { mayLogInHere } from './previewLogin';
import { seal, unseal } from './sealed';
import { writeSession, type Session } from './session';
import { getClientAssertion } from '../../../../api/lib/token';

const SCOPES = ['openid', 'profile', 'email'];
const CALLBACK_PATH = '/.auth/login/aad/callback';
const LOGIN_PURPOSE = 'login';
export const DEFAULT_RETURN = '/leitendenbereich';
export const FAILED_PATH = '/anmeldung-fehlgeschlagen';

const loginStateSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  returnTo: z.string(),
});
type LoginState = z.infer<typeof loginStateSchema>;

let client: ConfidentialClientApplication | undefined;
const crypto = new CryptoProvider();

function getClient(): ConfidentialClientApplication {
  client ??= new ConfidentialClientApplication({
    auth: {
      clientId: APP_CONFIG.azure.appClientId,
      authority: `https://login.microsoftonline.com/${APP_CONFIG.azure.tenantId}`,
      clientAssertion: getClientAssertion,
    },
  });
  return client;
}

/** Stands in for the origin of this app while a return path is resolved. */
const RETURN_BASE = 'https://stamm-phoenix-web.invalid';

/**
 * Only paths of this app, never another host. The path is resolved as the browser resolves the
 * `Location` header: it drops tabs and line breaks and reads `\` as `/`, so `/<tab>/evil` would
 * leave the app like `//evil` and `/\evil`. Returns the normalized path.
 */
export function safeReturnPath(
  value: string | null | undefined,
  fallback = DEFAULT_RETURN
): string {
  if (!value?.startsWith('/')) return fallback;
  let resolved: URL;
  try {
    resolved = new URL(value, RETURN_BASE);
  } catch {
    return fallback;
  }
  if (resolved.origin !== RETURN_BASE) return fallback;
  const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
  // Dot segments collapse while resolving (`/.//evil` → `//evil`), so the result is checked too
  return path.startsWith('//') || new URL(path, RETURN_BASE).origin !== RETURN_BASE
    ? fallback
    : path;
}

/** The hosts whose login callback is registered in the app registration. */
export function isKnownHost(host: string): boolean {
  return (
    ['www.stamm-phoenix.de', 'stamm-phoenix.de', 'neu.stamm-phoenix.de'].includes(host) ||
    host === APP_CONFIG.hosts.production ||
    (env.dev &&
      host === 'stamm-phoenix-dev.proudfield-37525178.germanywestcentral.azurecontainerapps.io') ||
    APP_CONFIG.hosts.isPreview(host)
  );
}

function callbackUrl(url: URL): string {
  if (url.protocol !== 'https:' || !isKnownHost(url.host))
    error(400, 'Unbekannte Adresse für die Anmeldung.');
  return `${url.origin}${CALLBACK_PATH}`;
}

function secure(url: URL): boolean {
  return url.protocol === 'https:';
}

export async function startLogin(url: URL, cookies: Cookies): Promise<never> {
  const returnTo = safeReturnPath(url.searchParams.get('post_login_redirect_uri'));
  const { verifier, challenge } = await crypto.generatePkceCodes();
  const state = crypto.createNewGuid();
  const nonce = crypto.createNewGuid();
  cookies.set(
    APP_CONFIG.session.loginCookie,
    seal(
      { state, nonce, verifier, returnTo },
      env.sessionSecret,
      LOGIN_PURPOSE,
      url.host,
      APP_CONFIG.session.loginMaxAgeSeconds
    ),
    {
      path: '/.auth/',
      httpOnly: true,
      secure: secure(url),
      sameSite: 'lax',
      maxAge: APP_CONFIG.session.loginMaxAgeSeconds,
    }
  );
  const target = await authorizationUrl(url, challenge, state, nonce);
  redirect(302, target, { external: ['https://login.microsoftonline.com'] });
}

export function authorizationUrl(
  url: URL,
  challenge: string,
  state: string,
  nonce: string
): Promise<string> {
  return getClient().getAuthCodeUrl({
    scopes: SCOPES,
    redirectUri: callbackUrl(url),
    codeChallenge: challenge,
    codeChallengeMethod: 'S256',
    state,
    nonce,
    responseMode: 'query',
  });
}

function claim(claims: Record<string, unknown>, name: string): string | undefined {
  const value = claims[name];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * The request that redeems the code. MSAL checks the nonce of the ID token only against the
 * nonce passed here, and rejects every token that has one when none is passed (`nonce_mismatch`).
 */
export function tokenRequest<T extends Pick<LoginState, 'nonce' | 'verifier'>>(
  code: string,
  redirectUri: string,
  pending: T
): AuthorizationCodeRequest {
  return {
    code,
    scopes: SCOPES,
    redirectUri,
    codeVerifier: pending.verifier,
    nonce: pending.nonce,
  };
}

/**
 * A redirect, not `error()`: SvelteKit drops the cookies of a thrown error, so the login cookie
 * would stay and a reload would redeem the used code again.
 */
function failed(returnTo: string): never {
  redirect(302, `${FAILED_PATH}?ziel=${encodeURIComponent(returnTo)}`);
}

export async function finishLogin(url: URL, cookies: Cookies): Promise<never> {
  const pending = loginStateSchema.safeParse(
    unseal(cookies.get(APP_CONFIG.session.loginCookie), env.sessionSecret, LOGIN_PURPOSE, url.host)
  );
  cookies.delete(APP_CONFIG.session.loginCookie, { path: '/.auth/' });
  // A browser blocking cookies must never be sent back to Microsoft in a loop.
  if (!pending.success) failed(DEFAULT_RETURN);
  const { returnTo } = pending.data;

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || state !== pending.data.state) {
    failed(returnTo);
  }

  const session = await redeemCode(url, code, pending.data);
  if (!session) {
    console.error('[anmeldung] Anmeldung abgelehnt');
    failed(returnTo);
  }
  writeSession(cookies, session, url);
  redirect(302, returnTo);
}

/** Both login flows validate the same claims, independently of any existing browser session. */
export async function redeemCode(
  url: URL,
  code: string,
  pending: Pick<LoginState, 'nonce' | 'verifier'>
): Promise<Session | undefined> {
  let result: AuthenticationResult;
  try {
    result = await getClient().acquireTokenByCode(tokenRequest(code, callbackUrl(url), pending));
  } catch {
    return undefined;
  }
  // Only the claims are needed; the in-memory token cache would otherwise grow with every login
  if (result.account) await getClient().getTokenCache().removeAccount(result.account);

  const claims = result.idTokenClaims as Record<string, unknown> | undefined;
  if (!claims || claims.nonce !== pending.nonce) return undefined;
  const oid = claim(claims, 'oid');
  const tid = claim(claims, 'tid');
  const login = claim(claims, 'preferred_username') ?? claim(claims, 'email');
  if (!oid || !login || tid !== APP_CONFIG.azure.tenantId) return undefined;
  // The test account of PR previews never gets a session elsewhere (previewLogin.ts)
  if (!mayLogInHere(login)) return undefined;
  // Only keep the configured Teams in the cookie. Missing/overage claims grant no roles.
  const groups = claims.groups;
  const previewGroups =
    IS_PR_PREVIEW && Array.isArray(groups)
      ? Object.values(CONFIG.staff.teams)
          .map((team) => team.groupId)
          .filter((id) => groups.includes(id))
      : undefined;
  return {
    oid,
    tid,
    login,
    previewGroups,
    name: claim(claims, 'name'),
    givenName: claim(claims, 'given_name'),
  };
}
