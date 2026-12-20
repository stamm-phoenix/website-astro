import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import type { NikolausBooking } from '../lib/nikolaus-booking-rows';
import type { DispoRow } from '../lib/nikolaus-dispo-list';
import { getBookingsOfDay } from '../lib/nikolaus-bookings-day';
import { dateToLocalParts } from '../lib/nikolaus-config';
import { getDispoRows } from '../lib/nikolaus-dispo-list';
import type { NikolausSettings } from '../lib/nikolaus-config';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { confirmedOfDay } from '../lib/nikolaus-day';
import { timeToMinutes } from '../lib/nikolaus-dispo';
import { getVisitedTime } from '../lib/nikolaus-visit-time';
import { computeVisitProgress } from '../lib/nikolaus-progress';
import { isErrorResponse, loadAuthorizedBooking, withNikolausNoStore } from '../lib/nikolaus-api';
import { NO_STORE_HEADERS } from '../lib/response-utils';

/**
 * On the visit day many families may keep this page open, each asking every few minutes.
 * The lists of the day are therefore read at most every 30 seconds per instance. The family's own
 * booking is found through the unique index on its token hash, so nobody else's data is cached
 * under a token.
 */

/** The phone contact of the day is only for emergencies: shown from this long before the slot. */

const cache = new Map<string, { expires: number; value: Promise<unknown> }>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { expires: Date.now() + 30_000, value });
  // A failed read is not kept, the next request tries again
  value.catch(() => cache.delete(key));
  return value;
}

const loadBookings = (date: string): Promise<NikolausBooking[]> =>
  cached(`bookings:${date}`, () => getBookingsOfDay(date));
const loadDispo = (date: string): Promise<DispoRow[]> =>
  cached(`dispo:${date}`, () => getDispoRows(date));
const loadSettings = (): Promise<NikolausSettings> =>
  cached('settings', () => getNikolausSettings());

function respond(jsonBody: Record<string, unknown>): HttpResponseInit {
  return { status: 200, headers: NO_STORE_HEADERS, jsonBody };
}

/**
 * POST: how far the Nikolaus still is from the family, like a parcel tracking. Only the number
 * of visits before the family's and the expected arrival are given – never where the team is
 * or anything about other families. `phase`:
 * - `none`: the booking is not confirmed, nothing to show
 * - `before` / `over`: the visit day has not come yet / is over
 * - `planning`: visit day, but the family is not (or no longer) in the saved Dispo
 * - `today`: visit day with progress
 * From two hours before the booked slot (`planning` and `today`) the answer also names the
 * contact of the day from the Steuerung (`contact`, or `null`); before that families write via
 * the contact form and never get the number.
 */
export async function GetNikolausProgressEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  const result = await loadAuthorizedBooking(request);
  if (isErrorResponse(result)) return result;
  const { booking } = result;

  if (booking.status !== 'Bestaetigt') return respond({ phase: 'none' });

  const [date] = booking.slotKey.split('T');
  const now = dateToLocalParts(new Date());
  if (now.date < date) return respond({ phase: 'before' });
  if (now.date > date) return respond({ phase: 'over' });

  const [allRows, bookings, settings] = await Promise.all([
    loadDispo(date),
    loadBookings(date),
    loadSettings(),
  ]);
  const [, slotTime] = booking.slotKey.split('T');
  const contact =
    timeToMinutes(now.time) >= timeToMinutes(slotTime) - 120 ? settings.dayContact : null;
  // Visits of bookings cancelled or moved to another day since the Dispo was saved are not
  // on the route any more and must not count as visits ahead
  const confirmed = new Set(confirmedOfDay(bookings, date).map((b) => b.id));
  const rows = allRows.filter((row) => confirmed.has(row.bookingId));
  const own = rows.find((row) => row.bookingId === booking.id);
  if (!own || own.slotKey !== booking.slotKey) return respond({ phase: 'planning', contact });

  const children = new Map(bookings.map((b) => [b.id, b.childrenCount]));
  const progress = computeVisitProgress(
    rows.map((row) => ({
      ...row,
      visitedAt: getVisitedTime(row.visitedAt),
      childrenCount: children.get(row.bookingId) ?? 0,
    })),
    booking.id,
    timeToMinutes(now.time)
  );
  if (!progress) return respond({ phase: 'planning', contact });

  return respond({
    phase: 'today',
    position: progress.position,
    stopsAhead: progress.stopsAhead,
    started: progress.started,
    plannedArrival: progress.plannedArrival,
    eta: progress.eta,
    delayMinutes: progress.delayMinutes,
    visited: progress.visited,
    contact,
  });
}

const defaultHandler = withNikolausNoStore(GetNikolausProgressEndpoint);
export default defaultHandler;

app.http('nikolausManageProgress', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'nikolaus/manage/progress',
  handler: defaultHandler,
});
