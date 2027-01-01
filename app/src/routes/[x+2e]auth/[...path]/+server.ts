import { redirect, type RequestHandler } from '@sveltejs/kit';
import { finishLogin, safeReturnPath, startLogin } from '#lib/server/login';
import { mobileCallback, mobileLogin } from '#lib/server/mobileLogin';
import { principalOf } from '#lib/server/principal';
import { clearSession, readSession } from '#lib/server/session';

// SvelteKit attaches cookies to the response returned by resolve(). A redirect
// constructed directly in the handle hook would lose the login and session cookies.
export const GET: RequestHandler = async (event) => {
  const { url, cookies, setHeaders } = event;
  const { pathname } = url;
  if (pathname === '/.auth/login/aad') return startLogin(url, cookies);
  if (pathname === '/.auth/login/aad/callback')
    return mobileCallback(url) ?? finishLogin(url, cookies);
  if (pathname === '/.auth/logout') {
    clearSession(cookies, url.protocol === 'https:');
    // The browser may keep private photos (cacheControl.ts), but not for the next person
    setHeaders({ 'clear-site-data': '"cache"' });
    return redirect(
      302,
      safeReturnPath(url.searchParams.get('post_logout_redirect_uri'), '/abgemeldet')
    );
  }
  if (pathname === '/.auth/me') {
    const session = readSession(cookies, url.host);
    const clientPrincipal = session ? await principalOf(session) : null;
    return Response.json({ clientPrincipal }, { headers: { 'cache-control': 'no-store' } });
  }
  return new Response(null, { status: 404 });
};

export const POST: RequestHandler = ({ url, request }) => mobileLogin(url, request);
