import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import { InternKarteKachel } from '../endpoints/intern-karte';
import { resetMapTiles } from '../lib/map-tiles';
import { mockNikolausSettings } from './fixtures/nikolaus-settings';

/** A tile of Uppsala at zoom 10, far from the starting point of the Nikolaus teams. */
const UPPSALA = { style: 'hell', z: '10', x: '562', y: '293.png' };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function setup(t: TestContext) {
  const previous = process.env.AZURE_MAPS_API_KEY;
  process.env.AZURE_MAPS_API_KEY = 'test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.AZURE_MAPS_API_KEY;
    else process.env.AZURE_MAPS_API_KEY = previous;
  });
  resetMapTiles();
  t.after(resetMapTiles);
  // The Nikolaus maps are off; the maps of the Leitendenbereich do not depend on them
  mockNikolausSettings(t, { publicActive: false, staffActive: false });
  return t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(PNG, {
        status: 200,
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=600' },
      })
  );
}

function request(login: boolean): HttpRequest {
  const headers: Record<string, string> = {};
  if (login) {
    headers['x-ms-client-principal'] = Buffer.from(
      JSON.stringify({
        identityProvider: 'aad',
        userId: 'x',
        userDetails: 'anna@example.test',
        userRoles: ['authenticated', 'team_leitende'],
      })
    ).toString('base64');
  }
  return new HttpRequest({
    url: `https://example.test/api/intern/karte/${Object.values(UPPSALA).join('/')}`,
    method: 'GET',
    headers,
    params: UPPSALA,
  });
}

test('Leitende get tiles anywhere in the world, also while the Nikolaus maps are off', async (t) => {
  const fetch = setup(t);
  const response = await InternKarteKachel(request(true), new InvocationContext());
  assert.equal(response.status, 200);
  assert.equal(
    (response.headers as Record<string, string>)['Cache-Control'],
    'private, max-age=600'
  );
  assert.equal(fetch.mock.callCount(), 1);
});

test('without a login there are no tiles of the whole world', async (t) => {
  const fetch = setup(t);
  const response = await InternKarteKachel(request(false), new InvocationContext());
  assert.equal(response.status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});
