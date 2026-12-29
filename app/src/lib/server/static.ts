import { createReadStream, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import {
  contentType,
  matchRoute,
  resolveBuilt,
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

export function serveAstro(
  request: Request,
  root = resolve(IS_DEV_DEPLOYMENT ? '../web/dist-dev' : '../web/dist'),
  /** Files to treat as missing */
  isHidden: (file: string) => boolean = () => false
): Response {
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const path = decodeURIComponent(new URL(request.url).pathname);
  const isFile = (file: string): boolean =>
    statSync(file, { throwIfNoEntry: false })?.isFile() === true;
  // Scripts and styles of the live pages come from a build of their own (livePages.ts)
  const locate = (file: string): string => {
    const baked = resolve(root, file);
    return file.startsWith('_astro/') && !isFile(baked) ? resolve(LIVE_CLIENT, file) : baked;
  };
  const result = resolveBuilt(
    routes,
    path,
    (file) => file !== 'staticwebapp.config.json' && !isHidden(file) && isFile(locate(file))
  );
  const { status, headers } = result;
  if (result.kind === 'redirect')
    return new Response(null, { status, headers: { ...headers, location: result.location } });
  if (result.kind === 'empty') return new Response(null, { status, headers });
  const body =
    request.method === 'HEAD'
      ? null
      : (Readable.toWeb(
          createReadStream(locate(result.file))
        ) as unknown as ReadableStream<Uint8Array>);
  return new Response(body, {
    status,
    headers: { ...headers, 'content-type': contentType(routes, result.file) },
  });
}
