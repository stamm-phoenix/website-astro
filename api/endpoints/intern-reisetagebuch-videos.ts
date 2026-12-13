import { app } from '@azure/functions';
import { staffHandler } from '../lib/handler';
import { NO_CONTENT, NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { darfSchreiben, REISE_VIDEO_TEIL_BYTES } from '../lib/reisetagebuch-model';
import {
  istVideoTeil,
  passtZuVideoTyp,
  leseVideoUpload,
  neuerVideoUpload,
  schliesseVideoAb,
  speichereVideoTeil,
} from '../lib/reisetagebuch-videos';
import { loescheReiseFoto } from '../lib/reisetagebuch-fotos';
import {
  loescheLiegengebliebeneFotos,
  reiseFotoDateiVergeben,
  speichereFotoZeile,
} from '../lib/reisetagebuch-foto-zeilen';
import {
  validateReiseVideoFertig,
  validateReiseVideoStart,
} from '../lib/validation/reisetagebuch-videos';
import { REISE_FORBIDDEN, istZugang, zugang } from '../lib/reisetagebuch-http';

/**
 * Uploading a video of the Reisetagebuch in parts (docs/reisetagebuch.md): start, the parts,
 * then finishing it with the still image. Like a photo, the video has no post until a post is
 * saved with it.
 */

const AREA = 'reisetagebuch';

/** POST `{ typ, bytes }`: an ID for the upload and the size of its parts. */
export const ReiseVideoStart = staffHandler(
  AREA,
  async (request, _context, principal) => {
    const z = await zugang(request, principal);
    if (!istZugang(z)) return z;
    if (!darfSchreiben(z.rolle)) return REISE_FORBIDDEN;
    const start = validateReiseVideoStart(await readJsonBody(request));
    return ok({ upload: neuerVideoUpload(start.typ), teilBytes: REISE_VIDEO_TEIL_BYTES }, 201);
  },
  { readOnly: true }
);

/** PUT: one part as the body, `index` counted from 0. */
export const ReiseVideoTeil = staffHandler(
  AREA,
  async (request, _context, principal) => {
    const z = await zugang(request, principal);
    if (!istZugang(z)) return z;
    if (!darfSchreiben(z.rolle)) return REISE_FORBIDDEN;
    const upload = leseVideoUpload(request.params.upload ?? '');
    const index = Number(request.params.index);
    if (!upload) return NOT_FOUND;
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!istVideoTeil(index, bytes.length)) {
      return errorResponse(
        400,
        'INVALID',
        'Ein Teil des Videos ist ungültig. Lade es noch einmal hoch.'
      );
    }
    if (index === 0 && !passtZuVideoTyp(bytes, upload.typ)) {
      return errorResponse(
        415,
        'INVALID',
        'Die Datei ist kein Video im Format MP4, MOV oder WebM.'
      );
    }
    await speichereVideoTeil(z.tagebuchId, upload, index, bytes);
    return NO_CONTENT;
  },
  { quiet: true }
);

/** POST: puts the parts together and records the video with its still image. */
export const ReiseVideoFertig = staffHandler(AREA, async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  if (!darfSchreiben(z.rolle)) return REISE_FORBIDDEN;
  const upload = leseVideoUpload(request.params.upload ?? '');
  if (!upload) return NOT_FOUND;
  const input = validateReiseVideoFertig(await readJsonBody(request));
  // The folder belongs to a recorded video already; finishing again must not touch it
  if (await reiseFotoDateiVergeben(upload.datei)) {
    return errorResponse(409, 'INCOMPLETE', 'Dieses Video ist schon gespeichert.');
  }
  await loescheLiegengebliebeneFotos(z.tagebuchId);
  const standbild = input.standbild
    ? new Uint8Array(Buffer.from(input.standbild, 'base64'))
    : undefined;
  const ergebnis = await schliesseVideoAb(z.tagebuchId, upload, input.bytes, standbild);
  if (ergebnis.status === 'unvollstaendig') {
    return errorResponse(
      409,
      'INCOMPLETE',
      'Das Video kam nicht vollständig an. Entferne es und lade es noch einmal hoch.'
    );
  }
  if (ergebnis.status === 'kein-video') {
    return errorResponse(415, 'INVALID', 'Die Datei ist kein Video im Format MP4, MOV oder WebM.');
  }
  try {
    const foto = await speichereFotoZeile(
      z.tagebuchId,
      {
        datei: upload.datei,
        typ: upload.typ,
        originalName: input.name,
        bytes: input.bytes,
        breite: ergebnis.breite,
        hoehe: ergebnis.hoehe,
        aufgenommenAm: input.aufgenommenAm,
        lat: input.lat,
        lon: input.lon,
        dauerMs: input.dauerMs,
      },
      z.login
    );
    return ok(foto, 201);
  } catch (error: unknown) {
    await loescheReiseFoto(z.tagebuchId, upload.datei).catch(() => undefined);
    throw error;
  }
});

app.http('internReisetagebuchVideos', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/videos',
  handler: ReiseVideoStart,
});

app.http('internReisetagebuchVideoTeil', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/videos/{upload}/teile/{index:int}',
  handler: ReiseVideoTeil,
});

app.http('internReisetagebuchVideoFertig', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/videos/{upload}/fertig',
  handler: ReiseVideoFertig,
});
