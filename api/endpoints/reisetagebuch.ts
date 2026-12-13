import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions';
import { isAltchaConfigured, verifyAltchaPayload } from '../lib/altcha';
import { parseId } from '../lib/db';
import { publicHandler } from '../lib/handler';
import { isTileStyle, parseTileAddress } from '../lib/map-tiles';
import { getGuestWorldMapTile, getWorldMapAttribution } from '../lib/map-tiles-welt';
import { errorResponse, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { getSiteUrl } from '../lib/site-url';
import { ValidationError } from '../lib/validation/errors';
import { leseGastTagebuch } from '../lib/reisetagebuch-lesen';
import {
  findeReiseLink,
  frageReiseZugangAn,
  reiseBesitzer,
  reiseGastLogin,
  reiseGastZuToken,
  reiseTagebuchZuBild,
  vergissReiseLinkVersand,
} from '../lib/reisetagebuch-gaeste';
import { sendeAnfrageAnBesitzer, sendeGastLink } from '../lib/reisetagebuch-mails';
import { ReiseRegelError } from '../lib/reisetagebuch-personen';
import { merkeGesehen } from '../lib/reisetagebuch-schreiben';
import { reiseFotoAntwort } from '../lib/reisetagebuch-foto-antwort';
import type { ReiseAnfrageErgebnis, ReiseGastAnsicht } from '../lib/reisetagebuch-model';
import { readReiseToken, validateReiseAnfrage } from '../lib/validation/reisetagebuch-gaeste';
import { validateReiseGesehen } from '../lib/validation/reisetagebuch';

/**
 * The public side of the Reisetagebuch (`/reisetagebuch`, docs/reisetagebuch.md): guests without
 * account ask for access with the secret link of a diary and read it with their personal link.
 * Both secrets travel in the body, never in the URL; the photos and map tiles carry the guest's
 * separate key `g`, which only opens pictures.
 */

const KONTAKT = 'kontakt@stamm-phoenix.de';

const LINK_UNGUELTIG = errorResponse(
  404,
  'NOT_FOUND',
  'Dieser Link gilt nicht mehr. Frag die Person, die ihn dir geschickt hat, nach einem neuen.'
);

function json(body: unknown, status = 200): HttpResponseInit {
  return { status, headers: NO_STORE_HEADERS, jsonBody: body };
}

function mitNoStore(response: HttpResponseInit): HttpResponseInit {
  return { ...response, headers: { ...NO_STORE_HEADERS, ...(response.headers as object) } };
}

/** Field errors of the request form, like the Pflege endpoints answer them. */
function ungueltig(error: ValidationError): HttpResponseInit {
  return json(
    {
      error: 'INVALID',
      code: 'INVALID',
      message: 'Bitte prüf deine Angaben.',
      fields: error.fields,
    },
    400
  );
}

/** POST `{ link }`: the title of the diary the secret link belongs to. */
export async function ReiseLinkEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const link = readReiseToken(await readJsonBody(request), 'link');
  const ziel = link ? await findeReiseLink(link) : undefined;
  if (!ziel) return mitNoStore(LINK_UNGUELTIG);
  return json({ titel: ziel.titel });
}

/**
 * POST `{ link, name, email, altcha, website }`: a request for access. Stored first; the mails
 * (the personal link with automatic approval, else a note to the owners) may fail without
 * losing it. An address that asked before gets its link again once it has access, at most
 * every ten minutes (`LINK_ERNEUT_MS`).
 */
export async function ReiseAnfrageEndpoint(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  if (!isAltchaConfigured()) {
    return mitNoStore(
      errorResponse(
        503,
        'UNAVAILABLE',
        `Die Anfrage ist gerade nicht möglich. Schreib uns bitte an ${KONTAKT}.`
      )
    );
  }
  const body = await readJsonBody(request);
  const ergebnis = (status: ReiseAnfrageErgebnis['status'], mail: boolean) =>
    json({ status, mailGesendet: mail } satisfies ReiseAnfrageErgebnis);
  // Honeypot: bots fill in the hidden field; pretend success, store nothing
  if (typeof body?.website === 'string' && body.website.trim() !== '') {
    return ergebnis('angefragt', true);
  }
  const link = readReiseToken(body, 'link');
  const ziel = link ? await findeReiseLink(link) : undefined;
  if (!ziel) return mitNoStore(LINK_UNGUELTIG);
  let input;
  try {
    input = validateReiseAnfrage(body);
  } catch (error: unknown) {
    if (error instanceof ValidationError) return ungueltig(error);
    throw error;
  }
  if (!(await verifyAltchaPayload(body?.altcha))) {
    return mitNoStore(
      errorResponse(
        403,
        'CAPTCHA_FAILED',
        'Die Prüfung, ob du ein Mensch bist, ist abgelaufen oder fehlgeschlagen. Bitte versuch es noch einmal.'
      )
    );
  }
  let anfrage;
  try {
    anfrage = await frageReiseZugangAn(ziel, input);
  } catch (error: unknown) {
    if (error instanceof ReiseRegelError) {
      return mitNoStore(errorResponse(429, 'QUOTA', error.message));
    }
    throw error;
  }
  const { gast } = anfrage;
  const siteUrl = getSiteUrl(request);
  let mailGesendet = true;
  if (anfrage.linkSenden) {
    try {
      await sendeGastLink(gast.email, {
        name: gast.name,
        titel: ziel.titel,
        token: gast.token,
        siteUrl,
      });
    } catch (error: unknown) {
      context.warn('Reisetagebuch: Link an Gast nicht verschickt', error);
      mailGesendet = false;
      // Not sent: the next request may try again at once
      await vergissReiseLinkVersand(gast.id).catch(() => undefined);
    }
  }
  if (anfrage.neu && gast.status === 'angefragt') {
    try {
      await sendeAnfrageAnBesitzer(await reiseBesitzer(ziel.tagebuchId), {
        tagebuchId: ziel.tagebuchId,
        titel: ziel.titel,
        name: gast.name,
        email: gast.email,
        siteUrl,
      });
    } catch (error: unknown) {
      // The request is stored; the owners see it under „Personen“
      context.warn('Reisetagebuch: Hinweis an Besitzer nicht verschickt', error);
    }
  }
  // Without automatic approval every request gets the same answer, so its content never tells
  // whether an address has access; one that has gets its link again by mail. The time of the
  // answer may (the mail is sent first), which needs the secret invitation link, an ALTCHA per
  // try and works once in `LINK_ERNEUT_MS` per address; accepted.
  return ziel.autoFreigabe ? ergebnis('freigegeben', mailGesendet) : ergebnis('angefragt', true);
}

/** POST `{ token }`: the diary as the guest of the personal link sees it. */
export async function ReiseAnsehenEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const token = readReiseToken(await readJsonBody(request), 'token');
  const gast = token ? await reiseGastZuToken(token) : undefined;
  if (!gast) return mitNoStore(LINK_UNGUELTIG);
  const tagebuch = await leseGastTagebuch(gast.tagebuchId, gast.gastId);
  if (!tagebuch) return mitNoStore(LINK_UNGUELTIG);
  return json({ tagebuch, name: gast.name, bild: gast.bild } satisfies ReiseGastAnsicht);
}

/** POST `{ token, beitraege }`: the posts the guest has seen on the screen. */
export async function ReiseGastGesehenEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const body = await readJsonBody(request);
  const token = readReiseToken(body, 'token');
  const gast = token ? await reiseGastZuToken(token) : undefined;
  if (!gast) return mitNoStore(LINK_UNGUELTIG);
  let beitraege;
  try {
    beitraege = validateReiseGesehen(body);
  } catch (error: unknown) {
    if (error instanceof ValidationError) return ungueltig(error);
    throw error;
  }
  await merkeGesehen(gast.tagebuchId, beitraege, {
    login: reiseGastLogin(gast.gastId),
    name: gast.name,
  });
  return { status: 204, headers: NO_STORE_HEADERS };
}

/** The diary whose pictures the key `g` of the query opens. */
async function bildZugang(request: HttpRequest): Promise<number | undefined> {
  const bild = new URL(request.url).searchParams.get('g') ?? '';
  return /^[A-Za-z0-9_-]{43}$/.test(bild) ? reiseTagebuchZuBild(bild) : undefined;
}

/**
 * GET `?g=&groesse=klein|gross|video`: a published photo or video for a guest. Of photos guests
 * get only the scaled versions, without the camera data of the originals; videos are served as
 * uploaded, with their metadata (docs/reisetagebuch.md, „Videos“).
 */
export async function ReiseGastFotoEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const fotoId = parseId(request.params.fotoId ?? '');
  const tagebuchId = await bildZugang(request);
  if (fotoId === undefined || tagebuchId === undefined) return mitNoStore(LINK_UNGUELTIG);
  const query = new URL(request.url).searchParams;
  const gewuenscht = query.get('groesse');
  const groesse = gewuenscht === 'klein' || gewuenscht === 'video' ? gewuenscht : 'gross';
  return reiseFotoAntwort(
    tagebuchId,
    fotoId,
    new URLSearchParams({ groesse }),
    undefined,
    request.headers.get('range')
  );
}

/** GET `?g=`: a map tile anywhere in the world for the map of a guest. */
export async function ReiseGastKachelEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const { style, z, x, y } = request.params;
  const address = parseTileAddress(style, z, x, y);
  if (!address || (await bildZugang(request)) === undefined) {
    return { status: 404, headers: NO_STORE_HEADERS };
  }
  const result = await getGuestWorldMapTile(address);
  if (result.status !== 'ok') return { status: 503, headers: NO_STORE_HEADERS };
  return {
    status: 200,
    headers: {
      'Content-Type': result.tile.contentType,
      'Cache-Control': `private, max-age=${result.tile.maxAgeSeconds}`,
    },
    body: result.tile.body,
  };
}

/** GET `?g=`: the copyright notices of the tiles at a zoom level. */
export async function ReiseGastKarteQuelleEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  const { style, z } = request.params;
  const zoom = /^\d{1,2}$/.test(z ?? '') ? Number(z) : NaN;
  if (!isTileStyle(style) || !Number.isInteger(zoom) || (await bildZugang(request)) === undefined) {
    return { status: 404, headers: NO_STORE_HEADERS };
  }
  const copyrights = await getWorldMapAttribution(style, zoom);
  return {
    status: 200,
    headers: { 'Cache-Control': copyrights.length ? 'private, max-age=3600' : 'no-store' },
    jsonBody: { copyrights },
  };
}

export const ReiseLink = publicHandler(ReiseLinkEndpoint);
export const ReiseAnfrage = publicHandler(ReiseAnfrageEndpoint);
export const ReiseAnsehen = publicHandler(ReiseAnsehenEndpoint);
export const ReiseGastGesehen = publicHandler(ReiseGastGesehenEndpoint);
export const ReiseGastFoto = publicHandler(ReiseGastFotoEndpoint);
export const ReiseGastKachel = publicHandler(ReiseGastKachelEndpoint);
export const ReiseGastKarteQuelle = publicHandler(ReiseGastKarteQuelleEndpoint);

app.http('reisetagebuchLink', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/link',
  handler: ReiseLink,
});

app.http('reisetagebuchAnfrage', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/anfrage',
  handler: ReiseAnfrage,
});

app.http('reisetagebuchAnsehen', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/ansehen',
  handler: ReiseAnsehen,
});

app.http('reisetagebuchGesehen', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/gesehen',
  handler: ReiseGastGesehen,
});

app.http('reisetagebuchFoto', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/fotos/{fotoId:int}',
  handler: ReiseGastFoto,
});

app.http('reisetagebuchKarte', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/karte/{style}/{z}/{x}/{y}',
  handler: ReiseGastKachel,
});

app.http('reisetagebuchKarteQuelle', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'reisetagebuch/karte-quelle/{style}/{z}',
  handler: ReiseGastKarteQuelle,
});
