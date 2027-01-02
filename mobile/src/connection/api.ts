import server from '../modules/generated/server.json';

export class ApiError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

interface BinaryBody {
  mime: string;
  bytes: Uint8Array;
}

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

async function fetchStaff(path: string, options: RequestOptions, planToken?: string, file?: BinaryBody) {
  const credential = session;
  if (!credential) throw new Error('Bitte melde dich erneut an.');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (planToken !== undefined) headers['x-essensplanung-token'] = planToken;
  else headers.Cookie = 'lw_session=' + credential;
  if (options.etag) headers['If-Match'] = options.etag;
  if (file) headers['Content-Type'] = file.mime;
  else if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + path, {
    method: options.method ?? 'GET', headers, credentials: 'omit',
    signal: options.signal ?? AbortSignal.timeout(30000),
    body: file?.bytes ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  }).catch(() => { throw new Error('Verbindung fehlgeschlagen. Prüfe vor dem erneuten Speichern den aktuellen Stand.'); });
  if (credential !== session) throw new Error('Das Konto wurde gewechselt.');
  if (response.status === 401 && planToken === undefined) {
    expired?.();
    throw new Error('Bitte melde dich erneut an.');
  }
  if ([401, 403].includes(response.status)) throw new Error('Du hast keinen Zugriff auf diesen Bereich.');
  if (response.status === 409 || response.status === 412) {
    const data: unknown = await response.json().catch(() => null);
    const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : '';
    throw new ApiError(code, 'Dieser Eintrag wurde geändert. Bitte lade ihn neu.');
  }
  if (!response.ok || response.redirected) throw new Error('Die Anfrage ist fehlgeschlagen. Prüfe den aktuellen Stand.');
  return response;
}

export async function fileBytes(path: string, body?: object): Promise<ArrayBuffer> {
  if (!safePath(path) || !path.startsWith('/api/intern/')) throw new Error('Ungültiger Dateipfad.');
  const credential = session;
  const response = await fetchStaff(path, body ? { method: 'POST', body } : {});
  const data = await response.arrayBuffer();
  if (credential !== session) throw new Error('Das Konto wurde gewechselt.');
  return data;
}

async function send<T>(path: string, options: RequestOptions, planToken?: string, file?: BinaryBody): Promise<T> {
  const credential = session;
  const response = await fetchStaff(path, options, planToken, file);
  const body = response.status === 204 ? '' : await response.text();
  if (credential !== session) throw new Error('Das Konto wurde gewechselt.');
  if (!body) return undefined as T;
  try { return JSON.parse(body) as T; }
  catch { throw new Error('Der Server hat unerwartet geantwortet.'); }
}

export async function sendBytes<T>(
  path: string, method: 'PUT' | 'POST', bytes: Uint8Array, mime: string, etag?: string,
): Promise<T> {
  if (!safePath(path) || !path.startsWith('/api/intern/')) throw new Error('Ungültiger Dateipfad.');
  return send<T>(path, { method, etag }, undefined, { bytes, mime });
}

export async function putPhoto<T>(path: string, photo: Uint8Array, etag?: string): Promise<T> {
  return sendBytes<T>(path, etag === undefined ? 'POST' : 'PUT', photo, 'image/jpeg', etag);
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
