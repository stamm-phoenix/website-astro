// Run in a separate Node process so module-level deployment checks see exactly the dev tuple.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { createServer } from 'node:http';

const host = 'stamm-phoenix-dev.proudfield-37525178.germanywestcentral.azurecontainerapps.io';
Object.assign(process.env, {
  CONTAINER_APP_NAME: 'stamm-phoenix-dev',
  APP_ENVIRONMENT: 'dev',
  PREVIEW_DATABASE: 'website-dev',
  PREVIEW_CONTAINER: 'website-dev',
  SESSION_SECRET: randomBytes(32).toString('hex'),
});
await access('../web/dist-dev/index.html');
const { handler } = await import('../build/handler.js');
const server = createServer((request, response) => {
  request.headers.host = host;
  return handler(request, response);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const local = 'http://127.0.0.1:' + server.address().port;
  for (const [path, status] of [
    ['/healthz', 200],
    ['/', 302],
    ['/kontakt/', 302],
    ['/api/protokoll-cutover-status', 401],
    ['/.auth/me', 200],
  ]) {
    const response = await fetch(local + path, { redirect: 'manual' });
    assert.equal(response.status, status, path);
    if (status === 302) {
      assert.match(response.headers.get('location'), /^\/\.auth\/login\/aad\?/);
      assert.match(response.headers.get('x-robots-tag'), /noindex/);
    }
  }
  console.log('Dev access checks passed');
} finally {
  server.close();
  server.closeAllConnections();
}
