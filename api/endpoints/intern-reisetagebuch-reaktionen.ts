import { app } from '@azure/functions';
import { parseId } from '../lib/db';
import { staffHandler } from '../lib/handler';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { readJsonBody } from '../lib/response-utils';
import { darfVerwalten } from '../lib/reisetagebuch-model';
import { leseReiseTagebuch } from '../lib/reisetagebuch-lesen';
import {
  loescheReiseKommentar,
  schreibeReiseKommentar,
  wechsleReiseReaktion,
} from '../lib/reisetagebuch-reaktionen';
import {
  validateReiseKommentar,
  validateReiseReaktion,
} from '../lib/validation/reisetagebuch-reaktionen';
import { istZugang, personVon, zugang } from '../lib/reisetagebuch-http';

/** Reactions and comments of Leitende in a diary they have access to; see docs/reisetagebuch.md. */

const AREA = 'reisetagebuch';

/** POST `{ beitragId, fotoId, emoji }`: adds the emoji of the person or takes it back. */
export const ReiseReaktionen = staffHandler(
  AREA,
  async (request, _context, principal) => {
    const z = await zugang(request, principal);
    if (!istZugang(z)) return z;
    const input = validateReiseReaktion(await readJsonBody(request));
    const person = await personVon(principal);
    await wechsleReiseReaktion(z.tagebuchId, input, { wer: person.login, name: person.name });
    return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
  },
  { quiet: true }
);

/** POST `{ beitragId, fotoId, text }`: a comment on a post or one of its photos. */
export const ReiseKommentare = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const input = validateReiseKommentar(await readJsonBody(request));
  const person = await personVon(principal);
  await schreibeReiseKommentar(z.tagebuchId, input, { wer: person.login, name: person.name });
  return ok(await leseReiseTagebuch(z.tagebuchId, z.login), 201);
});

/** DELETE: the own comment, or any comment for owners. */
export const ReiseKommentar = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const kommentarId = parseId(request.params.kommentarId ?? '');
  if (kommentarId === undefined) return NOT_FOUND;
  await loescheReiseKommentar(z.tagebuchId, kommentarId, z.login, darfVerwalten(z.rolle));
  return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
});

app.http('internReisetagebuchReaktionen', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/reaktionen',
  handler: ReiseReaktionen,
});

app.http('internReisetagebuchKommentare', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/kommentare',
  handler: ReiseKommentare,
});

app.http('internReisetagebuchKommentar', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/kommentare/{kommentarId:int}',
  handler: ReiseKommentar,
});
