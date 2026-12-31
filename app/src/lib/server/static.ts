import { createReadStream, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import {
  contentType,
  matchRoute,
  resolveBuilt,
  CSP_HEADER,
  type SwaConfig,
} from '../../../../web/scripts/built-site';
import config from '../../../../web/public/staticwebapp.config.json';
import { IS_DEV_DEPLOYMENT } from '../../../../api/lib/runtime-deployment';

// The same table drives the demo server (web/scripts/serve-built.ts) and the local SWA CLI.
export const routes = config as SwaConfig;
export function responseHeaders(path: string): Record<string, string> {
  return { ...routes.globalHeaders, ...matchRoute(routes, path)?.headers };
}

const LIVE_CLIENT = resolve('../web/dist-live/client');
const ASTRO_ROOT = resolve(IS_DEV_DEPLOYMENT ? '../web/dist-dev' : '../web/dist');
const astroPolicies = new Map<string, string>();

export function astroPolicy(root = ASTRO_ROOT): string {
  const cached = astroPolicies.get(root);
  if (cached) return cached;
  const file = resolve(root, 'staticwebapp.config.json');
  const built = JSON.parse(readFileSync(file, 'utf8')) as SwaConfig;
  const policy = built.globalHeaders?.[CSP_HEADER];
  if (!policy?.startsWith('script-src ')) throw new Error(`Missing Astro script CSP in ${file}`);
  astroPolicies.set(root, policy);
  return policy;
}

export function serveAstro(
  request: Request,
  root = ASTRO_ROOT,
  /** Files to treat as missing */
  isHidden: (file: string) => boolean = () => false
): Response {
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const path = decodeURIComponent(new URL(request.url).pathname);
  const isFile = (file: string): boolean =>
    statSync(file, { throwIfNoEntry: false })?.isFile() === true;
  const locate = (file: string): string | undefined => {
    const baked = resolve(root, file);
    if (isFile(baked)) return baked;
    // Scripts and styles of the live pages come from a build of their own (livePages.ts)
    if (!file.startsWith('_astro/')) return undefined;
    const live = resolve(LIVE_CLIENT, file);
    return isFile(live) ? live : undefined;
  };
  // resolveBuilt stops at the first successful candidate. Keep its absolute path for the stream.
  let filePath: string | undefined;
  const result = resolveBuilt(routes, path, (file) => {
    if (file === 'staticwebapp.config.json' || isHidden(file)) return false;
    filePath = locate(file);
    return filePath !== undefined;
  });
  const { status, headers } = result;
  if (result.kind === 'redirect')
    return new Response(null, { status, headers: { ...headers, location: result.location } });
  if (result.kind === 'empty') return new Response(null, { status, headers });
  if (filePath === undefined) throw new Error(`Missing resolved path for ${result.file}`);
  const mime = contentType(routes, result.file);
  if (mime.startsWith('text/html')) headers[CSP_HEADER] = astroPolicy(root);
  const body =
    request.method === 'HEAD'
      ? null
      : (Readable.toWeb(createReadStream(filePath)) as unknown as ReadableStream<Uint8Array>);
  return new Response(body, {
    status,
    headers: { ...headers, 'content-type': mime },
  });
}
