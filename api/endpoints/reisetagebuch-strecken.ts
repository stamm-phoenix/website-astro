import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { publicHandler, staffHandler } from '../lib/handler';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { leseGastTagebuch, leseReiseTagebuch } from '../lib/reisetagebuch-lesen';
import { reiseGastZuToken } from '../lib/reisetagebuch-gaeste';
import { routeReiseStrecken } from '../lib/reisetagebuch-strecken';
import { istZugang, zugang } from '../lib/reisetagebuch-http';
import { readReiseToken } from '../lib/validation/reisetagebuch-gaeste';

/**
 * The legs of a diary along roads and paths for its map (docs/reisetagebuch.md, „Karte“). The
 * legs come from the diary as the person sees it, so nobody can route places of their choosing.
 */

/** GET: the courses for Leitende with access. */
export const ReiseStrecken = staffHandler('reisetagebuch', async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const tagebuch = await leseReiseTagebuch(z.tagebuchId, z.login);
  if (!tagebuch) return NOT_FOUND;
  return ok({ strecken: await routeReiseStrecken(tagebuch.beitraege) });
});

/** POST `{ token }`: the courses for a guest with the personal link. */
export async function ReiseGastStreckenEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const token = readReiseToken(await readJsonBody(request), 'token');
  const gast = token ? await reiseGastZuToken(token) : undefined;
  const tagebuch = gast ? await leseGastTagebuch(gast.tagebuchId, gast.gastId) : undefined;
  if (!tagebuch) {
    return {
      ...errorResponse(
        404,
        'NOT_FOUND',
        'Dieser Link gilt nicht mehr. Frag die Person, die ihn dir geschickt hat, nach einem neuen.'
      ),
      headers: NO_STORE_HEADERS,
    };
  }
  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: { strecken: await routeReiseStrecken(tagebuch.beitraege) },
  };
}

export const ReiseGastStrecken = publicHandler(ReiseGastStreckenEndpoint);

app.http('internReisetagebuchStrecken', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/strecken',
  handler: ReiseStrecken,
});

app.http('reisetagebuchStrecken', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/strecken',
  handler: ReiseGastStrecken,
});
