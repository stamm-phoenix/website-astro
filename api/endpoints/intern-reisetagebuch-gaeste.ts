import { app, type InvocationContext } from '@azure/functions';
import { parseId } from '../lib/db';
import { staffHandler } from '../lib/handler';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { getSiteUrl } from '../lib/site-url';
import { darfVerwalten } from '../lib/reisetagebuch-model';
import { leseReiseTagebuch } from '../lib/reisetagebuch-lesen';
import {
  aendereReiseGastLink,
  entferneReiseGast,
  gibReiseGastFrei,
  leseReiseGast,
  type ReiseGastZeile,
} from '../lib/reisetagebuch-gaeste';
import { sendeGastLink } from '../lib/reisetagebuch-mails';
import {
  validateReiseGastAktion,
  validateReiseGastLinkAenderung,
} from '../lib/validation/reisetagebuch-gaeste';
import { REISE_FORBIDDEN, istZugang, zugang } from '../lib/reisetagebuch-http';

/** Owners manage the guests without account of a diary; see docs/reisetagebuch.md. */

const AREA = 'reisetagebuch';

/** Sends the personal link; false if the mail failed (the access stays). */
async function mailGesendet(
  gast: ReiseGastZeile,
  titel: string,
  siteUrl: string,
  context: InvocationContext
): Promise<boolean> {
  try {
    await sendeGastLink(gast.email, { name: gast.name, titel, token: gast.token, siteUrl });
    return true;
  } catch (error: unknown) {
    context.warn('Reisetagebuch: Link an Gast nicht verschickt', error);
    return false;
  }
}

/** PATCH: switch the secret link on, renew or switch it off; automatic approval on or off. */
export const ReiseGastLink = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
  await aendereReiseGastLink(
    z.tagebuchId,
    validateReiseGastLinkAenderung(await readJsonBody(request))
  );
  return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
});

/**
 * POST `{ aktion: 'freigeben' | 'erneut-senden' }`: approve a request or send the personal link
 * again, both by mail; DELETE: reject a request or remove the access of a guest.
 */
export const ReiseGastItem = staffHandler(AREA, async (request, context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
  const gastId = parseId(request.params.gastId ?? '');
  if (gastId === undefined) return NOT_FOUND;
  if (request.method === 'DELETE') {
    await entferneReiseGast(z.tagebuchId, gastId);
    return ok({ tagebuch: await leseReiseTagebuch(z.tagebuchId, z.login) });
  }
  const aktion = validateReiseGastAktion(await readJsonBody(request));
  let gast = await leseReiseGast(z.tagebuchId, gastId);
  if (!gast) return NOT_FOUND;
  if (aktion === 'freigeben') gast = await gibReiseGastFrei(z.tagebuchId, gastId, z.login);
  else if (gast.status !== 'freigegeben') {
    return errorResponse(409, 'RULE', 'Gib die Anfrage zuerst frei.');
  }
  const tagebuch = await leseReiseTagebuch(z.tagebuchId, z.login);
  if (!tagebuch) return NOT_FOUND;
  return ok({
    tagebuch,
    mailGesendet: await mailGesendet(gast, tagebuch.titel, getSiteUrl(request), context),
  });
});

app.http('internReisetagebuchGastLink', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/gastlink',
  handler: ReiseGastLink,
});

app.http('internReisetagebuchGast', {
  methods: ['POST', 'DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/gaeste/{gastId:int}',
  handler: ReiseGastItem,
});
