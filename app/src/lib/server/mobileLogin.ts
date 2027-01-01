import { CryptoProvider } from '@azure/msal-node';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { STAFF_ROLE } from './access';
import { APP_CONFIG } from './config';
import { env } from './env';
import { authorizationUrl, isKnownHost, redeemCode } from './login';
import { principalOf } from './principal';
import { seal, unseal } from './sealed';
import { sessionValue } from './session';

const crypto = new CryptoProvider();
const PURPOSE = 'mobile-login';
const PREFIX = 'mobile.';
const HEADERS = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
const pendingSchema = z.strictObject({
  nonce: z.string().min(1),
  challenge: z.string().length(43),
});
const codeSchema = z.string().regex(/^[!-~]{1,8192}$/);
const exchangeSchema = z.strictObject({
  code: codeSchema,
  state: z.string().max(1024),
  verifier: z.string().regex(/^[a-zA-Z0-9._~-]{43,128}$/),
});

function failure(status: number): Response {
  return Response.json({ error: 'login_failed' }, { status, headers: HEADERS });
}

function readPending(url: URL, state: string): z.infer<typeof pendingSchema> | undefined {
  if (url.protocol !== 'https:' || !isKnownHost(url.host)) return;
  if (!state.startsWith(PREFIX) || state.length > 1024) return;
  const sealed = state.slice(PREFIX.length);
  // Only accept the exact URL-safe encoding produced by seal, including the full tag.
  const [version, ...parts] = sealed.split('.');
  if (version !== 'v1' || parts.length !== 3 || parts[0].length !== 16 || parts[2].length !== 22)
    return;
  if (parts.some((part) => Buffer.from(part, 'base64url').toString('base64url') !== part)) return;
  return pendingSchema.safeParse(unseal(sealed, env.sessionSecret, PURPOSE, url.host)).data;
}

/** Pass only the code back to the app. No browser cookie participates in this flow. */
export function mobileCallback(url: URL): Response | undefined {
  const states = url.searchParams.getAll('state');
  if (!states.some((state) => state.startsWith(PREFIX))) return;
  const [state] = states;
  if (states.length !== 1 || !readPending(url, state)) return failure(400);

  const target = new URL('de.stammphoenix.leitende://login');
  const codes = url.searchParams.getAll('code');
  const code = codeSchema.safeParse(codes[0]);
  if (code.success && codes.length === 1 && !url.searchParams.has('error')) {
    target.searchParams.set('code', code.data);
  } else {
    target.searchParams.set('error', 'login_failed');
  }
  target.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { ...HEADERS, location: target.href } });
}

async function start(url: URL): Promise<Response> {
  const { verifier, challenge } = await crypto.generatePkceCodes();
  const nonce = crypto.createNewGuid();
  const state =
    PREFIX +
    seal(
      { nonce, challenge },
      env.sessionSecret,
      PURPOSE,
      url.host,
      APP_CONFIG.session.loginMaxAgeSeconds
    );
  const target = new URL(await authorizationUrl(url, challenge, state, nonce));
  if (target.origin !== 'https://login.microsoftonline.com') return failure(502);
  // Signing out of the app does not clear the system browser's Microsoft session.
  target.searchParams.set('prompt', 'login');
  // A separate writing-tab ID for the protocol editor. Never reuse PKCE or session secrets.
  const editorId = crypto.createNewGuid();
  return Response.json({ url: target.href, verifier, state, editorId }, { headers: HEADERS });
}

async function exchange(url: URL, body: unknown): Promise<Response> {
  const parsed = exchangeSchema.safeParse(body);
  if (!parsed.success) return failure(400);
  const { code, state, verifier } = parsed.data;
  const pending = readPending(url, state);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  if (!pending || challenge !== pending.challenge) return failure(401);

  // Entra consumes the single-use code and verifies PKCE again when MSAL redeems it.
  const session = await redeemCode(url, code, { nonce: pending.nonce, verifier });
  if (!session) return failure(401);
  const principal = await principalOf(session);
  if (!principal.userRoles.includes(STAFF_ROLE)) return failure(403);
  return Response.json({ session: sessionValue(session, url.host) }, { headers: HEADERS });
}

export async function mobileLogin(url: URL, request: Request): Promise<Response> {
  if (url.pathname !== '/.auth/mobile/start' && url.pathname !== '/.auth/mobile/exchange')
    return new Response(null, { status: 404 });
  if (url.protocol !== 'https:' || !isKnownHost(url.host) || url.search) return failure(400);
  if (request.headers.has('origin')) return failure(403);
  const mime = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json') return failure(415);
  if (Number(request.headers.get('content-length')) > 16_384) return failure(413);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 16_384) return failure(413);
    body = JSON.parse(text);
  } catch {
    return failure(400);
  }
  try {
    if (url.pathname === '/.auth/mobile/start') {
      if (!z.strictObject({}).safeParse(body).success) return failure(400);
      return await start(url);
    }
    return await exchange(url, body);
  } catch {
    return failure(502);
  }
}
