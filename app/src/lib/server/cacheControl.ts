import { routeAccess } from './access';

const NO_STORE = 'no-store';
/** Cloudflare follows this header instead of `Cache-Control` and does not pass it on. */
export const CDN_CACHE_CONTROL = 'cloudflare-cdn-cache-control';

/**
 * How long a protected answer may be kept. An endpoint of the Leitendenbereich may let the
 * browser of the person keep a file (photos, map tiles): only with `private`, so neither
 * Cloudflare nor another shared cache stores it, whatever the address ends in. Everything else,
 * above all errors, is not stored.
 */
export function protectedCacheControl(
  pathname: string,
  status: number,
  wanted: string | null
): string {
  if (!pathname.startsWith('/api/') || routeAccess('GET', pathname) !== 'staff') return NO_STORE;
  if (status !== 200 && status !== 304) return NO_STORE;
  const directives = (wanted ?? '').split(',').map((part) => part.trim().toLowerCase());
  const kept =
    directives[0] === 'private' &&
    directives.some((directive) => /^max-age=\d+$/.test(directive)) &&
    !directives.some((directive) => /^(public|s-maxage=.*|no-store)$/.test(directive));
  return kept ? directives.join(', ') : NO_STORE;
}

/** Keeps an answer for one person out of every shared cache. */
export function protectAnswer(pathname: string, { status, headers }: Response): void {
  headers.set(
    'cache-control',
    protectedCacheControl(pathname, status, headers.get('cache-control'))
  );
  headers.delete(CDN_CACHE_CONTROL);
}
