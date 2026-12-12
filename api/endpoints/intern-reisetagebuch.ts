import { app } from '@azure/functions';
import { parseId } from '../lib/db';
import { staffHandler } from '../lib/handler';
import { NOT_FOUND, ok, readEtag, readIfMatch, requireEtag } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { getTaskDirectoryUsers } from '../lib/task-directory';
import { darfVerwalten } from '../lib/reisetagebuch-model';
import { ValidationError } from '../lib/validation/errors';
import { leseReiseTagebuch, listeReiseTagebuecher } from '../lib/reisetagebuch-lesen';
import {
  aendereReiseTagebuch,
  erstelleReiseTagebuch,
  loescheReiseTagebuch,
} from '../lib/reisetagebuch-schreiben';
import {
  aendereReisePersonRolle,
  entferneReisePerson,
  fuegeReisePersonHinzu,
} from '../lib/reisetagebuch-personen';
import {
  validateReisePerson,
  validateReiseRolle,
  validateReiseTagebuch,
} from '../lib/validation/reisetagebuch';
import {
  REISE_FORBIDDEN,
  istZugang,
  mitRegeln,
  personVon,
  zugang,
} from '../lib/reisetagebuch-http';

/**
 * The diaries of the Reisetagebuch and who has access to them. Every route below a diary
 * answers 404 to people without access. See docs/reisetagebuch.md.
 */

const AREA = 'reisetagebuch';

/** GET: the diaries of the person; POST: a new diary with the person as owner. */
export const ReiseTagebuecher = staffHandler(AREA, async (request, _context, principal) => {
  if (request.method === 'GET') {
    return ok({ tagebuecher: await listeReiseTagebuecher(principal.userDetails) });
  }
  const input = validateReiseTagebuch(await readJsonBody(request));
  const id = await erstelleReiseTagebuch(input, await personVon(principal));
  return ok({ id }, 201);
});

/** GET: the diary with its posts; PATCH: title and description; DELETE: the whole diary. */
export const ReiseTagebuchItem = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (request.method === 'GET') {
    const tagebuch = await leseReiseTagebuch(z.tagebuchId, z.login);
    return tagebuch ? ok(tagebuch) : NOT_FOUND;
  }
  if (!darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
  if (request.method === 'DELETE') {
    await loescheReiseTagebuch(z.tagebuchId, requireEtag(readIfMatch(request)));
    return ok({ geloescht: true });
  }
  const body = await readJsonBody(request);
  await aendereReiseTagebuch(
    z.tagebuchId,
    validateReiseTagebuch(body),
    requireEtag(readEtag(body))
  );
  return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
});

/** GET: Leitende to choose from (owners only); POST: give a Leitende access. */
export const ReisePersonen = staffHandler(AREA, async (request, context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
  let konten;
  try {
    konten = await getTaskDirectoryUsers();
  } catch (error: unknown) {
    // An empty list would look like nobody matches the search
    context.warn('Reisetagebuch: Verzeichnis der Leitenden nicht erreichbar', error);
    return errorResponse(
      503,
      'UNAVAILABLE',
      'Die Liste der Leitenden ist gerade nicht erreichbar. Schließe das Fenster und versuche es in ein paar Minuten noch einmal.'
    );
  }
  if (request.method === 'GET') {
    return ok({ konten: konten.map(({ login, name }) => ({ login: login.toLowerCase(), name })) });
  }
  const input = validateReisePerson(await readJsonBody(request));
  // Only accounts of the Leitende, with the name of the directory
  const konto = konten.find((k) => k.login.toLowerCase() === input.login);
  if (!konto) throw new ValidationError({ login: 'Bitte wähle eine Person aus der Liste.' });
  return mitRegeln(async () => {
    await fuegeReisePersonHinzu(z.tagebuchId, { ...input, name: konto.name }, z.login);
    return ok(await leseReiseTagebuch(z.tagebuchId, z.login), 201);
  });
});
  }
  const input = validateReisePerson(await readJsonBody(request));
  return mitRegeln(async () => {
    await fuegeReisePersonHinzu(z.tagebuchId, input, z.login);
    return ok(await leseReiseTagebuch(z.tagebuchId, z.login), 201);
  });
});

/**
 * PATCH: the role of a person (owners only); DELETE: remove the access. Everyone may remove
 * their own access, i.e. leave the diary.
 */
export const ReisePerson = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const personId = parseId(request.params.personId ?? '');
  if (personId === undefined) return NOT_FOUND;
  return mitRegeln(async () => {
    if (request.method === 'PATCH') {
      if (!darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
      await aendereReisePersonRolle(
        z.tagebuchId,
        personId,
        validateReiseRolle(await readJsonBody(request))
      );
      return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
    }
    const tagebuch = await leseReiseTagebuch(z.tagebuchId, z.login);
    const eigene = tagebuch?.personen.find((p) => p.login === z.login)?.id === personId;
    if (!eigene && !darfVerwalten(z.rolle)) return REISE_FORBIDDEN;
    await entferneReisePerson(z.tagebuchId, personId);
    return ok(eigene ? { verlassen: true } : await leseReiseTagebuch(z.tagebuchId, z.login));
  });
});

app.http('internReisetagebuch', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch',
  handler: ReiseTagebuecher,
});

app.http('internReisetagebuchItem', {
  methods: ['GET', 'PATCH', 'DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}',
  handler: ReiseTagebuchItem,
});

app.http('internReisetagebuchPersonen', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/personen',
  handler: ReisePersonen,
});

app.http('internReisetagebuchPerson', {
  methods: ['PATCH', 'DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/personen/{personId:int}',
  handler: ReisePerson,
});
