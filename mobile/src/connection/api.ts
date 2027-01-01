import server from '../modules/generated/server.json';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  etag?: string;
  signal?: AbortSignal;
}

export const origin = server.origin;
let session: string | null = null;
let editorId: string | undefined;
let expired: (() => void) | null = null;

export function protocolEditorId(): string | undefined {
  return editorId;
}

export function bindSession(value: string | null, onExpired: (() => void) | null, id?: string): void {
  editorId = value ? id : undefined;
  session = value;
  expired = onExpired;
}

function safePath(path: string): boolean {
  const name = path.split('?')[0];
  if (path === '/.auth/me') return true;
  return !/[\\#]|%2f|%5c|%2e|\/\.|\/\//i.test(name) && new URL(origin + path).pathname === name;
}

async function send<T>(path: string, options: RequestOptions, planToken?: string): Promise<T> {
  const credential = session;
  if (!credential) throw new Error('Bitte melde dich erneut an.');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (planToken !== undefined) headers['x-essensplanung-token'] = planToken;
  else headers.Cookie = 'lw_session=' + credential;
  if (options.etag) headers['If-Match'] = options.etag;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + path, {
    method: options.method ?? 'GET', headers, credentials: 'omit',
    signal: options.signal ?? AbortSignal.timeout(30000),
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }).catch(() => { throw new Error('Verbindung fehlgeschlagen. Prüfe vor dem erneuten Speichern den aktuellen Stand.'); });
  if (credential !== session) throw new Error('Das Konto wurde gewechselt.');
  if (response.status === 401 && planToken === undefined) {
    expired?.();
    throw new Error('Bitte melde dich erneut an.');
  }
  if ([401, 403].includes(response.status)) throw new Error('Du hast keinen Zugriff auf diesen Bereich.');
  if (response.status === 409 || response.status === 412) throw new Error('Dieser Eintrag wurde geändert. Bitte lade ihn neu.');
  if (!response.ok || response.redirected) throw new Error('Die Anfrage ist fehlgeschlagen. Prüfe den aktuellen Stand.');
  const body = response.status === 204 ? '' : await response.text();
  if (credential !== session) throw new Error('Das Konto wurde gewechselt.');
  if (!body) return undefined as T;
  try { return JSON.parse(body) as T; }
  catch { throw new Error('Der Server hat unerwartet geantwortet.'); }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!safePath(path) || !(path.startsWith('/api/intern/') || path === '/.auth/me' || path === '/api/vorstand')) {
    throw new Error('Ungültiger Bereich.');
  }
  return send<T>(path, options);
}

export async function essensplanungRequest<T>(path: string, token: string, options: RequestOptions = {}): Promise<T> {
  if (!token || !safePath(path) || !/^\/api\/essensplanung\/planung(?:\/|\?|$)/.test(path)) {
    throw new Error('Ungültige Planung.');
  }
  // The token alone can outlive a login or team membership. Check the current
  // account's grant before each call, including reads of an already open plan.
  const credential = session;
  const { planungen } = await request<{ planungen: { token: string }[] }>('/api/intern/essensplanung/meine', {
    signal: options.signal,
  });
  if (session !== credential || !planungen.some((plan) => plan.token === token)) {
    throw new Error('Diese Planung ist für dein Konto nicht mehr verfügbar.');
  }
  return send<T>(path, options, token);
}
