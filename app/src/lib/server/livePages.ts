import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { provideLiveSource, type SourceResponse } from '../../../../web/src/lib/content/liveSource';
import { onPublicContentChange } from '../../../../api/lib/public-content';
import { handleApiRequest } from './functions/router';
import { env } from './env';
import { LivePageCache, RETRY_MS } from './livePageCache';
import { monitor } from './monitoring';
import { serveAstro } from './static';

/**
 * Renders the public pages with content on the server, from the API in this process, instead of
 * serving the copies baked at build time (docs/eingebackene-inhalte.md). When a page cannot be
 * rendered, the baked one answers, except for blog posts: the baked copy may be of a post that has
 * been removed since.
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
 * Browsers ask every time (304 without a change). Cloudflare may keep a page until it is a minute
 * old, not for a minute from each answer, and an older one only while it fetches a new one or, for
 * an hour, while the server is down.
 */
export function liveCacheControl(freshFor: number): string {
  const seconds = Math.floor(freshFor / 1000);
  return `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=60, stale-if-error=3600`;
}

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

/** The baked copy of a post, under whatever spelling of its address. */
const isBakedPost = (file: string): boolean => /^blog\/\d+\/index\.html(?:\/|$)/.test(file);

function uncached(response: Response, status = response.status): Response {
  const answer = new Response(response.body, { status, headers: response.headers });
  answer.headers.set('cache-control', 'no-store');
  return answer;
}

function html(request: Request, body: string, headers: Record<string, string>): Response {
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  });
}

/**
 * Every request asks the database whether the post is published, and nobody may keep the answer:
 * a removed post is gone on every replica at once.
 */
async function servePost(
  request: Request,
  path: string,
  cache: LivePageCache,
  root?: string
): Promise<Response> {
  const page = await cache.getCurrent(path);
  if (page && page !== 'gone') return html(request, page.body, { 'cache-control': 'no-store' });
  // The page for missing posts; its script leads on to the live view (404.astro)
  const answer = uncached(serveAstro(request, root, isBakedPost), page ? 404 : 503);
  if (!page) answer.headers.set('retry-after', String(RETRY_MS / 1000));
  return answer;
}

/** The answer for everything that is no SvelteKit route: a live page or a file of the build. */
export async function servePublic(
  request: Request,
  cache = pages,
  root?: string
): Promise<Response> {
  if (!env.livePages) return serveAstro(request, root);
  const path = livePagePath(new URL(request.url).pathname);
  if (!path || !['GET', 'HEAD'].includes(request.method))
    return serveAstro(request, root, isBakedPost);
  if (BLOG_POST.test(path)) return servePost(request, path, cache, root);
  const answer = await cache.get(path);
  if (!answer) return uncached(serveAstro(request, root));
  const { page, freshFor } = answer;
  // Neither kept nor confirmed: this copy may be all there is because rendering fails
  if (!freshFor) return html(request, page.body, { 'cache-control': 'no-store' });
  const headers = { etag: page.etag, 'cache-control': liveCacheControl(freshFor) };
  if (matchesEtag(request.headers.get('if-none-match'), page.etag))
    return new Response(null, { status: 304, headers });
  return html(request, page.body, headers);
}
