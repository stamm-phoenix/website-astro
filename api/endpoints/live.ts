import { app } from '@azure/functions';
import { parseId } from '../lib/db';
import { planungHandler, zugangVon } from '../lib/essen-planung-http';
import { staffHandler } from '../lib/handler';
import { FAHRT_LIVE, PLANUNG_LIVE, PROTOKOLL_LIVE } from '../lib/live-quellen';
import { liveAntwort } from '../lib/live-stream';
import { readDate } from '../lib/nikolaus-day';
import {
  getNikolausSettingsForRead,
  getRequestSettings,
  nikolausGate,
} from '../lib/nikolaus-staff';
import { NOT_FOUND } from '../lib/pflege-api';
import { AREA } from '../lib/protokoll-editor-http';

/**
 * The live connections (`docs/leitendenbereich-app.md`, „Live-Aktualisierung“). Each checks the
 * access like the endpoint the page then loads the data from.
 */

/** GET: whether the Planung of the link changed. A replaced link ends the connection. */
export const EssensplanungLive = planungHandler(async (request) => {
  const zugang = await zugangVon(request);
  return liveAntwort({
    quelle: PLANUNG_LIVE,
    key: String(zugang.planungId),
    darf: async () => (await zugangVon(request)).planungId === zugang.planungId,
  });
});

/**
 * GET: whether the minutes changed or someone else writes. The login and the teams are checked with
 * every new connection, at the latest after `LIVE_ZEITEN.dauerMs`.
 */
export const ProtokollLive = staffHandler(AREA, async (request) => {
  const id = parseId(request.params.id ?? '');
  if (id === undefined || !(await PROTOKOLL_LIVE.lies([String(id)])).size) return NOT_FOUND;
  return liveAntwort({ quelle: PROTOKOLL_LIVE, key: String(id), darf: async () => true });
});

/** GET `?date=`: whether the routes of the day changed; ends when the modules are switched off. */
export const NikolausFahrtLive = staffHandler(
  'nikolaus-fahrt',
  async (request) => {
    const date = readDate(request, await getRequestSettings(request));
    if (!date) return NOT_FOUND;
    return liveAntwort({
      quelle: FAHRT_LIVE,
      key: date,
      darf: async () => (await getNikolausSettingsForRead()).staffActive,
    });
  },
  { gate: nikolausGate }
);

app.http('essensplanungLive', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'essensplanung/planung/ereignisse',
  handler: EssensplanungLive,
});

app.http('internProtokollEditorEreignisse', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/protokoll-editor/{id}/ereignisse',
  handler: ProtokollLive,
});

app.http('internNikolausFahrtEreignisse', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/fahrt/ereignisse',
  handler: NikolausFahrtLive,
});
