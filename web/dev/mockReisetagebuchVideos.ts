/** Video uploads of the demo Reisetagebuch: parts are kept in memory, nothing is converted. */
import { route, json, error, notFound, noContent } from './mockCore';
import { finde } from './mockReisetagebuch';
import { ICH, fotos, neueId } from './mock-data/reisetagebuch';
import { REISE_VIDEO_TEIL_BYTES } from '../../api/lib/reisetagebuch-model';
import { validateReiseVideoStart } from '../../api/lib/validation/reisetagebuch-videos';

const TYPEN: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
const uploads = new Map<string, Map<number, Buffer>>();

route('POST', '/api/intern/reisetagebuch/:id/videos', (req) => {
  if (!finde(req.params.id)) return notFound();
  const start = validateReiseVideoStart(req.json);
  const upload = `f${Date.now()}${neueId()}.${start.typ}`;
  uploads.set(upload, new Map());
  return json({ upload, teilBytes: REISE_VIDEO_TEIL_BYTES }, 201);
});

route('PUT', '/api/intern/reisetagebuch/:id/videos/:upload/teile/:index', (req) => {
  const teile = uploads.get(req.params.upload);
  if (!finde(req.params.id) || !teile) return notFound();
  teile.set(Number(req.params.index), Buffer.from(req.raw));
  return noContent();
});

route('POST', '/api/intern/reisetagebuch/:id/videos/:upload/fertig', (req) => {
  const t = finde(req.params.id);
  const teile = uploads.get(req.params.upload);
  if (!t || !teile) return notFound();
  const video = Buffer.concat([...teile.keys()].sort((a, b) => a - b).map((i) => teile.get(i)!));
  if (video.length !== Number(req.json?.bytes)) {
    return error(
      409,
      'INCOMPLETE',
      'Das Video kam nicht vollständig an. Entferne es und lade es noch einmal hoch.'
    );
  }
  uploads.delete(req.params.upload);
  const typ = req.params.upload.split('.').pop() ?? 'mp4';
  const standbild =
    typeof req.json?.standbild === 'string' ? Buffer.from(req.json.standbild, 'base64') : undefined;
  const dauerMs = typeof req.json?.dauerMs === 'number' ? req.json.dauerMs : null;
  const foto = {
    id: neueId(),
    tagebuchId: t.id,
    beitragId: null,
    farbe: '#1f2933',
    breite: 1280,
    hoehe: 720,
    aufgenommenAm: typeof req.json?.aufgenommenAm === 'string' ? req.json.aufgenommenAm : null,
    lat: null,
    lon: null,
    von: ICH,
    typ: TYPEN[typ],
    videoBytes: new Uint8Array(video),
    standbild: standbild ? new Uint8Array(standbild) : undefined,
    video: { dauerMs },
  };
  fotos.push(foto);
  const { id, breite, hoehe, aufgenommenAm, lat, lon } = foto;
  return json({ id, breite, hoehe, aufgenommenAm, lat, lon, video: foto.video }, 201);
});
