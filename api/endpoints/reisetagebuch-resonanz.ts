import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { publicHandler } from '../lib/handler';
import { errorResponse, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { getSqlErrorNumber } from '../lib/db';
import { ValidationError } from '../lib/validation/errors';
import { leseGastTagebuch } from '../lib/reisetagebuch-lesen';
import {
  reiseGastLogin,
  reiseGastZuToken,
  type ReiseGastZugang,
} from '../lib/reisetagebuch-gaeste';
import {
  loescheReiseKommentar,
  schreibeReiseKommentar,
  wechsleReiseReaktion,
} from '../lib/reisetagebuch-reaktionen';
import type { ReiseGastAnsicht } from '../lib/reisetagebuch-model';
import { readReiseToken } from '../lib/validation/reisetagebuch-gaeste';
import {
  validateReiseKommentar,
  validateReiseReaktion,
} from '../lib/validation/reisetagebuch-reaktionen';

/**
 * Reactions and comments of guests without account (docs/reisetagebuch.md). The personal link
 * travels in the body like for `/api/reisetagebuch/ansehen`; every answer is the guest's view.
 */

const LINK_UNGUELTIG = errorResponse(
  404,
  'NOT_FOUND',
  'Dieser Link gilt nicht mehr. Frag die Person, die ihn dir geschickt hat, nach einem neuen.'
);
const NICHT_GEFUNDEN = errorResponse(
  404,
  'NOT_FOUND',
  'Den Beitrag oder Kommentar gibt es nicht mehr. Lade die Seite neu.'
);

function mitNoStore(response: HttpResponseInit): HttpResponseInit {
  return { ...response, headers: { ...NO_STORE_HEADERS, ...(response.headers as object) } };
}

/**
 * Runs `work` for the guest of the personal link in the body and answers with the guest's view;
 * invalid input with field errors, missing posts or comments with 404.
 */
async function alsGast(
  request: HttpRequest,
  work: (gast: ReiseGastZugang, body: Record<string, unknown> | null) => Promise<void>
): Promise<HttpResponseInit> {
  const body = await readJsonBody(request);
  const token = readReiseToken(body, 'token');
  const gast = token ? await reiseGastZuToken(token) : undefined;
  if (!gast) return mitNoStore(LINK_UNGUELTIG);
  try {
    await work(gast, body);
  } catch (error: unknown) {
    if (error instanceof ValidationError) {
      return mitNoStore({
        status: 400,
        jsonBody: {
          error: 'INVALID',
          code: 'INVALID',
          message: 'Bitte prüf deine Eingabe.',
          fields: error.fields,
        },
      });
    }
    // A post deleted meanwhile, or one of another diary
    if ((error as { statusCode?: number }).statusCode === 404 || getSqlErrorNumber(error) === 547) {
      return mitNoStore(NICHT_GEFUNDEN);
    }
    throw error;
  }
  const tagebuch = await leseGastTagebuch(gast.tagebuchId, gast.gastId);
  if (!tagebuch) return mitNoStore(LINK_UNGUELTIG);
  return mitNoStore({
    status: 200,
    jsonBody: { tagebuch, name: gast.name, bild: gast.bild } satisfies ReiseGastAnsicht,
  });
}

/** POST `{ token, beitragId, fotoId, emoji }`: adds the emoji of the guest or takes it back. */
export function ReiseGastReaktionEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  return alsGast(request, (gast, body) =>
    wechsleReiseReaktion(gast.tagebuchId, validateReiseReaktion(body), {
      wer: reiseGastLogin(gast.gastId),
      name: gast.name,
    })
  );
}

/** POST `{ token, beitragId, fotoId, text }`: a comment of the guest. */
export function ReiseGastKommentarEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  return alsGast(request, (gast, body) =>
    schreibeReiseKommentar(gast.tagebuchId, validateReiseKommentar(body), {
      wer: reiseGastLogin(gast.gastId),
      name: gast.name,
    })
  );
}

/** POST `{ token, kommentarId }`: deletes a comment the guest wrote. */
export function ReiseGastKommentarLoeschenEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  return alsGast(request, async (gast, body) => {
    const id = body?.kommentarId;
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
      throw new ValidationError({ kommentarId: 'Der Kommentar ist ungültig. Lade die Seite neu.' });
    }
    await loescheReiseKommentar(gast.tagebuchId, id, reiseGastLogin(gast.gastId), false);
  });
}

export const ReiseGastReaktion = publicHandler(ReiseGastReaktionEndpoint);
export const ReiseGastKommentar = publicHandler(ReiseGastKommentarEndpoint);
export const ReiseGastKommentarLoeschen = publicHandler(ReiseGastKommentarLoeschenEndpoint);

app.http('reisetagebuchReaktion', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/reaktion',
  handler: ReiseGastReaktion,
});

app.http('reisetagebuchKommentar', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/kommentar',
  handler: ReiseGastKommentar,
});

app.http('reisetagebuchKommentarLoeschen', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/kommentar-loeschen',
  handler: ReiseGastKommentarLoeschen,
});
