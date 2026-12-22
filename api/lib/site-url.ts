import type { HttpRequest } from '@azure/functions';

import { PRODUCTION_SITE_URL } from './public-site';
import { previewNumber } from './preview-config';
import { DEV_HOST } from './dev-deployment';
export { PRODUCTION_SITE_URL } from './public-site';

/**
 * Hosts that may appear in links sent by mail: the custom domain, the hosts of the Container
 * Apps (production, dev, PR previews) and local development. Other hosts are ignored so that a forged Host header cannot put a
 * foreign domain into a mail that carries a private token.
 */
const ALLOWED_HOSTS = [
  /^neu\.stamm-phoenix\.de$/,
  /^stamm-phoenix-web\.proudfield-37525178\.germanywestcentral\.azurecontainerapps\.io$/,
  new RegExp(`^${DEV_HOST.replaceAll('.', '\\.')}$`),
  /^(www\.)?stamm-phoenix\.de$/,
];
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** Turns a header value or URL into a site origin if it names an allowed host. */
function allowedOrigin(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return undefined;
  }
  if (LOCAL_HOSTS.includes(url.hostname)) return `http://${url.host}`;
  if (
    url.port ||
    (!previewNumber(url.hostname) && !ALLOWED_HOSTS.some((host) => host.test(url.hostname)))
  )
    return undefined;
  return `https://${url.hostname}`;
}

/**
 * Returns the origin of the site the request was sent to, so that mail links point to the
 * environment that sent them (production, a pull request preview or local development).
 * The container drops forwarded headers of the browser (`app/src/hooks.server.ts`); the local SWA
 * CLI passes the address in `x-ms-original-url` and `x-forwarded-host`.
 */
export function getSiteUrl(request: HttpRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0].trim();
  return (
    allowedOrigin(request.headers.get('x-ms-original-url')) ??
    allowedOrigin(forwardedHost) ??
    allowedOrigin(request.url) ??
    PRODUCTION_SITE_URL
  );
}
