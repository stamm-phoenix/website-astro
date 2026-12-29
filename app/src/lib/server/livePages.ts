import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { provideLiveSource, type SourceResponse } from '../../../../web/src/lib/content/liveSource';
import { onPublicContentChange } from '../../../../api/lib/public-content';
import { handleApiRequest } from './functions/router';
import { env } from './env';
import { LivePageCache } from './livePageCache';
import { monitor } from './monitoring';
import { serveAstro } from './static';

/**
 * Renders the public pages with content on the server, from the API in this process, instead of
 * serving the copies baked at build time (docs/eingebackene-inhalte.md). When a page cannot be
 * rendered, the baked one answers.
 */

/**
 * Only these pages are rendered and may be kept by shared caches. They are the same for every
 * visitor: the rendering gets the address below, never the query, cookies or headers of a request.
 */
const PAGES: ReadonlySet<string> = new Set([
  '/',
  '/aktionen/',
  '/blog/',
  '/datenschutz/',
  '/downloads/',
  '/fragen-und-antworten/',
  '/gruppenstunden/',
  '/impressum/',
  '/kontakt/',
  '/vorstand/',
]);
const BLOG_POST = /^\/blog\/[1-9]\d{0,8}\/$/;
const ORIGIN = 'https://www.stamm-phoenix.de';

/**
 * Browsers ask every time (304 without a change). Cloudflare may keep a page for a minute, and
 * an older one only while it fetches a new one or, for an hour, while the server is down.
 */
export const LIVE_CACHE_CONTROL =
  'public, max-age=0, s-maxage=60, stale-while-revalidate=60, stale-if-error=3600';

/** The address a page is rendered for, or `undefined` for everything that is not live. */
export function livePagePath(pathname: string): string | undefined {
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return PAGES.has(path) || BLOG_POST.test(path) ? path : undefined;
}

/** What an anonymous visitor gets from the API. */
async function liveSource(path: string): Promise<SourceResponse> {
  if (!path.startsWith('/api/') || path.startsWith('/api/intern'))
    throw new Error('Public pages only read the public API');
  const response = env.mockApi
    ? await fetch(`http://127.0.0.1:${process.env.PORT ?? 4321}${path}`)
    : await handleApiRequest(new Request(ORIGIN + path));
  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    body: new Uint8Array(await response.arrayBuffer()),
  };
}

type RenderPage = (request: Request) => Promise<Response>;
let renderer: Promise<RenderPage> | undefined;

function loadRenderer(): Promise<RenderPage> {
  renderer ??= (async () => {
    provideLiveSource(liveSource);
    const entry = pathToFileURL(resolve('../web/dist-live/server/entry.mjs')).href;
    const module = (await import(/* @vite-ignore */ entry)) as { renderPage: RenderPage };
    return module.renderPage;
  })();
  return renderer;
}

const pages = new LivePageCache({
  render: (path) =>
    // An operation of its own: a page may be rendered after the request that asked for it
    monitor(
      'GET live-page',
      async () => {
        const response = await (await loadRenderer())(new Request(ORIGIN + path));
        return { status: response.status, body: await response.text() };
      },
      ({ status }) => status
    ),
  onError: (error) =>
    // Without the message, which can contain addresses
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'live-page-failed',
        error: error instanceof Error ? error.name : 'UnknownError',
      })
    ),
});
onPublicContentChange(() => pages.invalidate());

/** Renders the start page once, so the first visitor after a start does not wait for the code. */
export async function warmUpLivePages(): Promise<void> {
  if (env.livePages) await pages.get('/');
}

function matchesEtag(header: string | null, etag: string): boolean {
  return !!header?.split(',').some((tag) => tag.trim() === etag);
}

/** The answer for everything that is no SvelteKit route: a live page or a file of the build. */
export async function servePublic(request: Request, cache = pages): Promise<Response> {
  const url = new URL(request.url);
  const path = livePagePath(url.pathname);
  if (!env.livePages || !path || !['GET', 'HEAD'].includes(request.method))
    return serveAstro(request);
  const page = await cache.get(path);
  if (!page) return serveAstro(request);
  // Not the baked copy of a post that is no longer published
  if (page === 'gone') return serveAstro(new Request(new URL('/blog/entfernt', url), request));
  const headers = { etag: page.etag, 'cache-control': LIVE_CACHE_CONTROL };
  if (matchesEtag(request.headers.get('if-none-match'), page.etag))
    return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : page.body, {
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  });
}
