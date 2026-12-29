import { monitor } from '#lib/server/monitoring';
/**
 * Every request passes here: the login addresses of Static Web Apps (`/.auth/*`), the API of
 * website-astro (`/api/*`) and the protection of the pages, as `staticwebapp.config.json` does
 * it for the website.
 */
import { responseHeaders } from '#lib/server/static';
import { servePublic } from '#lib/server/livePages';
import { isRedirect, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { protectedCacheControl } from '#lib/server/cacheControl';
import { warmUpPage } from '#lib/server/pageWarmUp';
import { startWarmUp } from '#lib/server/warmUp';
import { handleApiRequest } from '#lib/server/functions/router';
import { initialRequests, loadInitialAnswers, respondWith } from '#lib/server/initialAnswers';
import type { Ask } from '#lib/server/initialAnswers';
import { principalHeader, principalOf } from '#lib/server/principal';
import { readSession } from '#lib/server/session';
import { env, matchesDeployment } from '#lib/server/env';
import { STAFF_ROLE, routeAccess } from '#lib/server/access';
import { MOVED_PAGES, staffRegistryPath } from '#lib/staffPages';
import type { ClientPrincipal } from '../../api/lib/staff-principal-model';
import { DEV_HOST } from '../../api/lib/dev-deployment';

const PRINCIPAL_HEADER = 'x-ms-client-principal';

export const init: ServerInit = () => startWarmUp();

/** The API request with the principal of the login instead of anything the browser sent. */
async function forwardToApi(event: RequestEvent): Promise<Response> {
  const { request } = event;
  const headers = new Headers(request.headers);
  headers.delete(PRINCIPAL_HEADER);
  headers.delete('x-ms-original-url');
  headers.delete('x-forwarded-host');
  const principal = event.locals.principal;
  if (principal) headers.set(PRINCIPAL_HEADER, principalHeader(principal));
  const forwarded = new Request(request.url, {
    method: request.method,
    headers,
    body: request.body,
    signal: request.signal,
    // @ts-expect-error Node needs it to stream a request body; not yet in the DOM types
    duplex: 'half',
  });
  return handleApiRequest(forwarded);
}

/** The page with the data of its first view (`initialAnswers.ts`), asked for as `principal`. */
async function resolveWithData(
  event: RequestEvent,
  resolve: Parameters<Handle>[0]['resolve'],
  principal: ClientPrincipal,
  ask: Ask,
  waitMs?: number
): Promise<Response> {
  const requests = initialRequests(event, principal.userRoles);
  if (requests.length === 0) return resolve(event);
  const load = await loadInitialAnswers(requests, principal, ask, waitMs);
  return respondWith(load, (transformPageChunk) => resolve(event, { transformPageChunk }));
}

/** Asks the API in this process, with a span of its own like a request of the browser. */
function askApi({ url }: RequestEvent, principal: ClientPrincipal): Ask {
  return (path, headers) =>
    monitor(
      'GET initial',
      () =>
        handleApiRequest(
          new Request(new URL(path, url), {
            headers: { ...headers, [PRINCIPAL_HEADER]: principalHeader(principal) },
          })
        ),
      (response) => response.status
    );
}

/** The demo API delays its answers on purpose (`READ_DELAY_MS` in web/dev/mockApi.ts). */
const MOCK_WAIT_MS = 1000;

/** The demo API answers in front of this server (`scripts/mock.mjs`), so it is asked over HTTP. */
async function resolveMock(
  event: RequestEvent,
  resolve: Parameters<Handle>[0]['resolve']
): Promise<Response> {
  const mockOrigin = process.env.MOCK_API_ORIGIN;
  if (!mockOrigin || !event.route.id?.startsWith('/leitendenbereich')) return resolve(event);
  const cookie = event.request.headers.get('cookie') ?? '';
  const ask: Ask = (path, headers) =>
    fetch(new URL(path, mockOrigin), { headers: { ...headers, cookie } });
  const me = (await (await ask('/.auth/me', {})).json()) as {
    clientPrincipal: ClientPrincipal | null;
  };
  if (!me.clientPrincipal) return resolve(event);
  return resolveWithData(event, resolve, me.clientPrincipal, ask, MOCK_WAIT_MS);
}

function isDevAsset(pathname: string): boolean {
  return (
    /^\/(?:_astro|assets|images|fonts)\//.test(pathname) ||
    /^\/(?:favicon\.ico|robots\.txt|site\.webmanifest)$/.test(pathname) ||
    (!pathname.startsWith('/api/') &&
      /\.[a-f0-9]{8,}\.(?:js|css|woff2?|png|jpe?g|webp|svg)$/.test(pathname))
  );
}

function requestAccess(method: string, pathname: string): 'public' | 'staff' | 'none' {
  const configured = routeAccess(method, pathname);
  if (configured === 'none') return 'none';
  if (!env.dev) return configured;
  if (
    pathname.startsWith('/.auth/') ||
    pathname === '/healthz' ||
    pathname === '/logout' ||
    ['/anmeldung-fehlgeschlagen', '/kein-zugang', '/abgemeldet'].includes(pathname) ||
    isDevAsset(pathname)
  ) {
    return 'public';
  }
  return 'staff';
}

const handleRequest: Handle = async ({ event, resolve }): Promise<Response> => {
  const { pathname } = event.url;
  if (pathname === '/logout')
    return redirect(302, '/.auth/logout?post_logout_redirect_uri=/abgemeldet');

  const access = requestAccess(event.request.method, pathname);
  if (access === 'public' && !pathname.startsWith('/api/')) return resolve(event);
  const session = readSession(event.cookies, event.url.host);
  event.locals.principal = session ? await principalOf(session) : undefined;
  const roles = event.locals.principal?.userRoles ?? [];

  if (access === 'staff' && !roles.includes(STAFF_ROLE)) {
    if (pathname.startsWith('/api/')) {
      return Response.json(
        { error: { code: session ? 'FORBIDDEN' : 'UNAUTHENTICATED' } },
        { status: session ? 403 : 401 }
      );
    }
    if (!session) {
      return redirect(
        302,
        `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(pathname + event.url.search)}`
      );
    }
    return redirect(302, '/kein-zugang');
  }
  if (pathname.startsWith('/api/')) return forwardToApi(event);
  if (event.request.method === 'GET' && event.route.id && event.locals.principal)
    warmUpPage(event.url, event.locals.principal);
  if (event.locals.principal) {
    const { principal } = event.locals;
    return resolveWithData(event, resolve, principal, askApi(event, principal));
  }
  return resolve(event);
};

/**
 * BaseLayout.astro marks the body of a bare page (no background pattern) in its HTML. The
 * layout keeps the class right on navigations; this sets it before the first paint.
 */
function withBareBody(resolve: Parameters<Handle>[0]['resolve']): Parameters<Handle>[0]['resolve'] {
  return (event, opts) => {
    if (!MOVED_PAGES[staffRegistryPath(event.url.pathname)]?.bare) return resolve(event, opts);
    return resolve(event, {
      ...opts,
      transformPageChunk: async (input) => {
        const html = input.html.replace('<body class="', '<body class="is-bare ');
        return opts?.transformPageChunk?.({ ...input, html }) ?? html;
      },
    });
  };
}

const serve: Handle = async (input) => {
  const { event } = input;
  const { pathname } = event.url;
  if (event.url.hostname === DEV_HOST && !env.dev) return new Response(null, { status: 421 });
  if (pathname === '/healthz') return new Response('ok');
  if (env.inAzure && !matchesDeployment(event.url.hostname))
    return new Response(null, { status: 421 });
  const access = requestAccess(event.request.method, pathname);
  if (access === 'none') return new Response(null, { status: 404 });
  const resolve = withBareBody((event, options) =>
    event.route.id ? input.resolve(event, options) : servePublic(event.request)
  );
  let response: Response;
  try {
    response =
      env.mockApi && !env.inAzure
        ? await resolveMock(event, resolve)
        : await handleRequest({ event, resolve });
  } catch (reason) {
    if (!isRedirect(reason)) throw reason;
    response = new Response(null, {
      status: reason.status,
      headers: { location: reason.location },
    });
  }
  for (const [name, value] of Object.entries(responseHeaders(decodeURIComponent(pathname)))) {
    if (!response.headers.has(name)) response.headers.set(name, value);
  }
  if (access === 'staff' || /^\/(api\/|\.auth\/|logout$)/.test(pathname))
    response.headers.set(
      'cache-control',
      protectedCacheControl(pathname, response.status, response.headers.get('cache-control'))
    );
  // A rendered SvelteKit document contains a nonce unique to this response.
  else if (response.headers.get('x-sveltekit-page') === 'true')
    response.headers.set('cache-control', 'no-store');
  if (!['www.stamm-phoenix.de', 'stamm-phoenix.de'].includes(event.url.hostname))
    response.headers.set('x-robots-tag', 'noindex, nofollow');
  // Shared caches may only keep pages that say so (livePages.ts)
  if (
    !response.headers.has('cache-control') &&
    response.headers.get('content-type')?.startsWith('text/html')
  )
    response.headers.set('cache-control', 'private, no-cache');
  return response;
};

export const handle: Handle = async (input) => {
  const { url, request, route } = input.event;
  if (url.pathname === '/healthz' || isDevAsset(url.pathname)) return serve(input);
  const method = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(request.method)
    ? request.method
    : 'OTHER';
  return monitor(
    `${method} ${route.id ?? 'page'}`,
    async () => serve(input),
    (response) => response.status
  );
};
