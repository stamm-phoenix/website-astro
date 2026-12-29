// Run inside the final image, without Azure credentials or a database.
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
try {
  assert.equal(await (await check('/healthz', 200)).text(), 'ok');
  const config = JSON.parse(await readFile('../web/dist/staticwebapp.config.json', 'utf8'));
  const astroPolicy = config.globalHeaders['Content-Security-Policy'];
  assert.match(astroPolicy, /^script-src [^;]*'sha256-/);
  for (const [path, file, status] of [
    ['/', 'index.html', 200],
    ['/nonexistent-aca-smoke', '404.html', 404],
    ['/leitendenbereich.webmanifest', 'leitendenbereich.webmanifest', 200],
  ]) {
    const response = await check(path, status);
    assert.equal(await response.text(), await readFile(`../web/dist/${file}`, 'utf8'), file);
    if (file.endsWith('.html')) {
      assert.equal(response.headers.get('content-security-policy'), astroPolicy, path);
    }
  }
  const nonces = new Set();
  for (const path of ['/abgemeldet', '/abgemeldet', '/anmeldung-fehlgeschlagen']) {
    const response = await check(path, 200);
    const policy = response.headers.get('content-security-policy') ?? '';
    const scriptPolicy = policy
      .split(';')
      .find((entry) => entry.trimStart().startsWith('script-src '));
    assert.ok(scriptPolicy, `${path}: enforcing script-src`);
    assert.doesNotMatch(scriptPolicy, /'unsafe-inline'/);
    const nonce = scriptPolicy.match(/'nonce-([^']+)'/)?.[1];
    assert.ok(nonce, `${path}: nonce in the policy`);
    assert.ok(!nonces.has(nonce), `${path}: fresh nonce for every response`);
    nonces.add(nonce);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const html = await response.text();
    assert.match(html, /import\([^\n]*\/_app\/immutable\//, `${path}: SvelteKit bootstrap`);
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
    assert.ok(scripts.length >= 3, `${path}: the template and bootstrap scripts rendered`);
    for (const [, attributes] of scripts) {
      if (!/\bsrc=/i.test(attributes)) {
        assert.equal(attributes.match(/\bnonce="([^"]+)"/i)?.[1], nonce, path);
      }
    }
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
  console.log('Container HTTP checks passed');
} finally {
  server.close();
  server.closeAllConnections();
}
