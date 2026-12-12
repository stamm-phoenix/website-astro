import { app, type HttpResponseInit } from '@azure/functions';
import { staffHandler } from '../lib/handler';
import { isTileStyle, parseTileAddress } from '../lib/map-tiles';
import { getWorldMapAttribution, getWorldMapTile } from '../lib/map-tiles-welt';

/**
 * GET `/api/intern/karte/<hell|dunkel>/<z>/<x>/<y>.png` and `/api/intern/karte-quelle/<style>/<z>`:
 * map tiles anywhere in the world and their copyright notices, for maps of the Leitendenbereich
 * such as the Reisetagebuch. Like the Nikolaus tiles, only the browser may keep them.
 */
export const InternKarteKachel = staffHandler(
  'karte',
  async (request): Promise<HttpResponseInit> => {
    const { style, z, x, y } = request.params;
    const address = parseTileAddress(style, z, x, y);
    if (!address) return { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } };
    const result = await getWorldMapTile(address);
    if (result.status !== 'ok') return { status: 503, headers: { 'Cache-Control': 'no-store' } };
    return {
      status: 200,
      headers: {
        'Content-Type': result.tile.contentType,
        'Cache-Control': `private, max-age=${result.tile.maxAgeSeconds}`,
      },
      body: result.tile.body,
    };
  }
);

export const InternKarteQuelle = staffHandler('karte', async (request) => {
  const { style, z } = request.params;
  const zoom = /^\d{1,2}$/.test(z ?? '') ? Number(z) : NaN;
  if (!isTileStyle(style) || !Number.isInteger(zoom)) return { status: 404 };
  const copyrights = await getWorldMapAttribution(style, zoom);
  return {
    status: 200,
    headers: { 'Cache-Control': copyrights.length ? 'private, max-age=3600' : 'no-store' },
    jsonBody: { copyrights },
  };
});

app.http('internKarteKachel', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/karte/{style}/{z}/{x}/{y}',
  handler: InternKarteKachel,
});

app.http('internKarteQuelle', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/karte-quelle/{style}/{z}',
  handler: InternKarteQuelle,
});
