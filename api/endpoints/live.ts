import { app } from '@azure/functions';
import type { HttpResponseInit } from '@azure/functions';
import { parseId } from '../lib/db';
import { planungHandler, zugangVon } from '../lib/essen-planung-http';
import { staffHandler } from '../lib/handler';
import { FAHRT_LIVE, PLANUNG_LIVE, PROTOKOLL_LIVE } from '../lib/live-quellen';
import { liveAntwort, type LiveAnfrage } from '../lib/live-stream';
import { readDate, readDateParam } from '../lib/nikolaus-day';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { nikolausGate } from '../lib/nikolaus-staff';
import { NOT_FOUND } from '../lib/pflege-api';
import { AREA } from '../lib/protokoll-editor-http';

/**
 * The live connections (`docs/leitendenbereich-app.md`, „Live-Aktualisierung“). Each checks the
 * access like the endpoint the page then loads the data from.
 */

/** The stream is one of the DOM types; Azure Functions names its own type for the same thing. */
async function antworte(anfrage: LiveAnfrage): Promise<HttpResponseInit> {
  return (await liveAntwort(anfrage)) as HttpResponseInit;
}

/** GET: whether the Planung of the link changed. A replaced link ends the connection. */
export const EssensplanungLive = planungHandler(async (request) => {
  const zugang = await zugangVon(request);
  return antworte({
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
  return antworte({ quelle: PROTOKOLL_LIVE, key: String(id), darf: async () => true });
});

/**
 * GET `?date=`: whether the routes of the day changed. Ends when the modules are switched off or the
 * day is no longer one of the Nikolausdienst; both are read fresh, not from the copy of a replica.
 */
export const NikolausFahrtLive = staffHandler(
  'nikolaus-fahrt',
  async (request) => {
    const date = readDateParam(request);
    const darf = async (): Promise<boolean> => {
      const settings = await getNikolausSettings();
      return settings.staffActive && readDate(request, settings) !== null;
    };
    if (!date || !(await darf())) return NOT_FOUND;
    return antworte({ quelle: FAHRT_LIVE, key: date, darf });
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
