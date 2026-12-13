import { app } from '@azure/functions';
import { parseId } from '../lib/db';
import { staffHandler } from '../lib/handler';
import { NO_CONTENT, NOT_FOUND, ok, readEtag, readIfMatch, requireEtag } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import {
  REISE_FOTO_MAX_BYTES,
  darfBeitragAendern,
  darfSchreiben,
} from '../lib/reisetagebuch-model';
import { leseBeitragAutoren, leseReiseTagebuch } from '../lib/reisetagebuch-lesen';
import {
  aendereReiseBeitrag,
  erstelleReiseBeitrag,
  loescheReiseBeitrag,
  merkeGesehen,
} from '../lib/reisetagebuch-schreiben';
import {
  loescheLiegengebliebeneFotos,
  loescheUnveroeffentlichtesFoto,
  speichereFotoZeile,
} from '../lib/reisetagebuch-foto-zeilen';
import {
  erkenneFotoTyp,
  loescheReiseFoto,
  neueFotoDatei,
  speichereReiseFoto,
} from '../lib/reisetagebuch-fotos';
import {
  OrtssucheNichtErreichbar,
  benenneReiseOrt,
  sucheReiseOrte,
} from '../lib/reisetagebuch-orte';
import {
  readReiseFotoAngaben,
  readReiseOrtAnfrage,
  validateReiseBeitrag,
  validateReiseGesehen,
} from '../lib/validation/reisetagebuch';
import { REISE_FORBIDDEN, istZugang, personVon, zugang } from '../lib/reisetagebuch-http';
import { reiseFotoAntwort } from '../lib/reisetagebuch-foto-antwort';

/** Posts and photos of the Reisetagebuch; see docs/reisetagebuch.md. */

const AREA = 'reisetagebuch';

/** POST: a new post with photos uploaded before (`/fotos`). */
export const ReiseBeitraege = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfSchreiben(z.rolle)) return REISE_FORBIDDEN;
  const input = validateReiseBeitrag(await readJsonBody(request));
  const id = await erstelleReiseBeitrag(z.tagebuchId, input, await personVon(principal));
  return ok({ id, tagebuch: await leseReiseTagebuch(z.tagebuchId, z.login) }, 201);
});

/** PATCH: change a post; DELETE: delete it with its photos. */
export const ReiseBeitrag = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const beitragId = parseId(request.params.beitragId ?? '');
  if (beitragId === undefined) return NOT_FOUND;
  const autoren = await leseBeitragAutoren(z.tagebuchId, beitragId);
  if (autoren === undefined) return NOT_FOUND;
  if (!darfBeitragAendern(z.rolle, { autoren }, z.login)) return REISE_FORBIDDEN;
  if (request.method === 'DELETE') {
    await loescheReiseBeitrag(z.tagebuchId, beitragId, requireEtag(readIfMatch(request)));
  } else {
    const body = await readJsonBody(request);
    await aendereReiseBeitrag(
      z.tagebuchId,
      beitragId,
      validateReiseBeitrag(body),
      requireEtag(readEtag(body)),
      await personVon(principal)
    );
  }
  return ok(await leseReiseTagebuch(z.tagebuchId, z.login));
});

/**
 * POST: upload one photo as the body (JPEG, PNG or WebP); the query carries what the browser
 * read from the camera data. The photo has no post until a post is saved with it.
 */
export const ReiseFotos = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfSchreiben(z.rolle)) return REISE_FORBIDDEN;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > REISE_FOTO_MAX_BYTES) {
    return errorResponse(413, 'TOO_LARGE', 'Das Foto ist zu groß (höchstens 30 MB).');
  }
  const typ = erkenneFotoTyp(bytes);
  if (typ === 'heic') {
    return errorResponse(
      415,
      'HEIC',
      'Dieses Foto ist im Format HEIC gespeichert. Wähle es über die Fotomediathek aus oder speichere es als JPEG und lade es dann hoch.'
    );
  }
  if (!typ) {
    return errorResponse(415, 'INVALID', 'Bitte ein Foto im Format JPEG, PNG oder WebP hochladen.');
  }
  // Left over from forms that were never saved; the files would otherwise stay for good
  await loescheLiegengebliebeneFotos(z.tagebuchId);
  const angaben = readReiseFotoAngaben(new URL(request.url).searchParams);
  const datei = neueFotoDatei();
  const groesse = await speichereReiseFoto(z.tagebuchId, datei, typ, bytes);
  if (!groesse) {
    return errorResponse(
      415,
      'INVALID',
      'Das Foto ließ sich nicht lesen. Ist die Datei beschädigt?'
    );
  }
  try {
    const foto = await speichereFotoZeile(
      z.tagebuchId,
      {
        datei,
        typ,
        originalName: angaben.name,
        bytes: bytes.length,
        ...groesse,
        aufgenommenAm: angaben.aufgenommenAm,
        lat: angaben.lat,
        lon: angaben.lon,
      },
      z.login
    );
    return ok(foto, 201);
  } catch (error: unknown) {
    await loescheReiseFoto(z.tagebuchId, datei).catch(() => undefined);
    throw error;
  }
});

/** GET: a photo in one size (`?groesse=`, `&download=1` as file); DELETE: an unsaved photo. */
export const ReiseFotoItem = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  const fotoId = parseId(request.params.fotoId ?? '');
  if (fotoId === undefined) return NOT_FOUND;
  if (request.method === 'DELETE') {
    const geloescht = await loescheUnveroeffentlichtesFoto(z.tagebuchId, fotoId, z.login);
    return geloescht ? NO_CONTENT : NOT_FOUND;
  }
  return reiseFotoAntwort(
    z.tagebuchId,
    fotoId,
    new URL(request.url).searchParams,
    z.login,
    request.headers.get('range')
  );
});

/** POST: the posts the person has seen on the screen. */
export const ReiseGesehen = staffHandler(
  AREA,
  async (request, _context, principal) => {
    const z = await zugang(request, principal);
    if (!istZugang(z)) return z;
    const beitraege = validateReiseGesehen(await readJsonBody(request));
    await merkeGesehen(z.tagebuchId, beitraege, await personVon(principal));
    return NO_CONTENT;
  },
  { quiet: true }
);

/** GET: places for `?suche=`, or the name of the town at `?lat=&lon=`. */
export const ReiseOrte = staffHandler(AREA, async (request) => {
  const anfrage = readReiseOrtAnfrage(new URL(request.url).searchParams);
  try {
    if ('suche' in anfrage) return ok({ orte: await sucheReiseOrte(anfrage.suche) });
    return ok({ ort: await benenneReiseOrt(anfrage.lat, anfrage.lon) });
  } catch (error: unknown) {
    if (!(error instanceof OrtssucheNichtErreichbar)) throw error;
    return errorResponse(
      503,
      'UNAVAILABLE',
      'Die Ortssuche ist gerade nicht erreichbar. Trag den Ort einfach als Text ein.'
    );
  }
});

app.http('internReisetagebuchBeitraege', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/beitraege',
  handler: ReiseBeitraege,
});

app.http('internReisetagebuchBeitrag', {
  methods: ['PATCH', 'DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/beitraege/{beitragId:int}',
  handler: ReiseBeitrag,
});

app.http('internReisetagebuchFotos', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/fotos',
  handler: ReiseFotos,
});

app.http('internReisetagebuchFoto', {
  methods: ['GET', 'DELETE'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/fotos/{fotoId:int}',
  handler: ReiseFotoItem,
});

app.http('internReisetagebuchGesehen', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/gesehen',
  handler: ReiseGesehen,
});

app.http('internReisetagebuchOrte', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/orte',
  handler: ReiseOrte,
});
