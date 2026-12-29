// Run inside the final image, without Azure credentials or a database.
import { AsyncLocalStorage } from 'node:async_hooks';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';

process.env.SESSION_SECRET = randomBytes(32).toString('hex');
const { handler } = await import('../build/handler.js');
const server = createServer(handler).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
async function check(path, status, headers = {}) {
  const response = await fetch(origin + path, {
    redirect: 'manual',
    headers,
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status, path);
  return response;
}
/** The pages rendered per request: without an API the baked ones answer, with one they render. */
async function checkLivePages() {
  process.env.LIVE_PUBLIC_PAGES = '1';
  const fallback = await check('/blog/', 200);
  assert.equal(await fallback.text(), await readFile('../web/dist/blog/index.html', 'utf8'));
  assert.equal(fallback.headers.get('cache-control'), 'no-store');
  // Pages that are always baked
  assert.equal((await check('/nikolaus/', 200)).headers.get('cache-control'), 'private, no-cache');
  // The baked copy of a post may be of one that has been removed
  assert.equal((await check('/blog/1/', 503)).headers.get('cache-control'), 'no-store');
  assert.equal((await check('/leitendenbereich', 302)).headers.get('cache-control'), 'no-store');
  const nikolaus = { publicActive: false, days: [] };
  const post = { id: '1', title: 'Titel', date: '2026-01-01', excerpt: '', content: '<p>Text</p>' };
  const rendering = new AsyncLocalStorage();
  globalThis[Symbol.for('stamm-phoenix.live-content')] = async (path) => {
    rendering.getStore()?.push(path);
    const answers = { '/api/nikolaus/settings': nikolaus, '/api/blog/1': post };
    return {
      status: 200,
      contentType: 'application/json',
      body: new TextEncoder().encode(JSON.stringify(answers[path] ?? [])),
    };
  };
  const { renderPage } = await import('../../web/dist-live/server/entry.mjs');
  // livePages.ts learns this way which version of a post a rendering shows
  const read = [];
  const postPage = await rendering.run(read, () =>
    renderPage(new Request('https://www.stamm-phoenix.de/blog/1/'))
  );
  assert.ok((await postPage.text()).includes('Titel'));
  assert.equal(read.filter((path) => path === '/api/blog/1').length, 1);
  for (const path of ['/', '/aktionen/', '/blog/', '/downloads/', '/gruppenstunden/']) {
    const page = await renderPage(new Request(`https://www.stamm-phoenix.de${path}`));
    assert.equal(page.status, 200, path);
    const html = await page.text();
    assert.ok(html.includes('</html>'), path);
    for (const [, asset] of html.matchAll(/(?:src|href|component-url)="(\/_astro\/[^"]+)"/g))
      await check(asset, 200);
  }
}
try {
  assert.equal(await (await check('/healthz', 200)).text(), 'ok');
  for (const [path, file, status] of [
    ['/', 'index.html', 200],
    ['/nonexistent-aca-smoke', '404.html', 404],
    ['/leitendenbereich.webmanifest', 'leitendenbereich.webmanifest', 200],
  ]) {
    const response = await check(path, status);
    assert.equal(await response.text(), await readFile(`../web/dist/${file}`, 'utf8'), file);
  }
  assert.match((await check('/login', 302)).headers.get('location'), /^\/.auth\/login\/aad/);
  assert.deepEqual(await (await check('/.auth/me', 200)).json(), { clientPrincipal: null });
  // Verify the HTTP response, not just writes to a fake Cookies object.
  const expired = await check('/.auth/login/aad/callback', 302);
  assert.match(expired.headers.get('location'), /^\/anmeldung-fehlgeschlagen\?/);
  assert.match(expired.headers.get('set-cookie') ?? '', /^lw_login=;.*Max-Age=0/i);
  assert.equal(expired.headers.get('cache-control'), 'no-store');
  const logout = await check('/.auth/logout', 302);
  assert.match(logout.headers.get('set-cookie') ?? '', /^lw_session=;.*Max-Age=0/i);
  assert.equal(logout.headers.get('clear-site-data'), '"cache"');
  for (const path of [
    '/leitendenbereich',
    '/leitendenbereich/abrechnung/123',
    '/%6ceitendenbereich/index.html',
  ]) {
    const response = await check(path, 302);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('location'), /^\/\.auth\/login\/aad/);
  }
  await check('/api/intern/test', 401, {
    'x-ms-client-principal': Buffer.from(JSON.stringify({ userRoles: ['team_leitende'] })).toString(
      'base64'
    ),
  });
  // An endpoint of the API that answers without a database
  assert.equal((await (await check('/api/leitende/x/image', 404)).json()).code, 'NOT_FOUND');
  await check('/staticwebapp.config.json', 404);
  await checkLivePages();
  console.log('Container HTTP checks passed');
} finally {
  server.close();
  server.closeAllConnections();
}
