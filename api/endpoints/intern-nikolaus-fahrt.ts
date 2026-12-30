import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import type { NikolausBooking } from '../lib/nikolaus-booking-rows';
import type { DispoRow } from '../lib/nikolaus-dispo-list';
import { getBookingsOfDay } from '../lib/nikolaus-bookings-day';
import { getNikolausTeams } from '../lib/nikolaus-config';
import {
  getRequestSettings,
  isNikolausStaffError,
  readAsNikolausStaff,
  nikolausGate,
} from '../lib/nikolaus-staff';
import { getVisitedTime } from '../lib/nikolaus-visit-time';
import { getDispoRows, getDispoVisitVersion, setDispoVisited } from '../lib/nikolaus-dispo-list';
import { confirmedOfDay, getTeamMembers, readDate, readDateParam } from '../lib/nikolaus-day';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { getTravelMatrix } from '../lib/travel-times';
import { getTeamNames, withTeamNames } from '../lib/nikolaus-team-names';
import { toLocation } from '../lib/nikolaus-api';
import { validateDispoVisit } from '../lib/validation/nikolaus-dispo';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { NikolausStateConflictError } from '../lib/nikolaus-state';
import { NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { publicHandler, staffHandler } from '../lib/handler';

/** One visit of a team's route with what the team needs at the door. */
function toFahrtStop(row: DispoRow, booking: NikolausBooking) {
  return {
    bookingId: row.bookingId,
    order: row.order,
    plannedArrival: row.plannedArrival,
    slotKey: booking.slotKey,
    /** The booking was moved to another slot after the Dispo was saved. */
    moved: row.slotKey !== booking.slotKey,
    visited: row.visited,
    visitedAt: getVisitedTime(row.visitedAt),
    visitVersion: getDispoVisitVersion(row),
    familyName: booking.familyName,
    phone: booking.phone,
    street: booking.street,
    postalCode: booking.postalCode,
    city: booking.city,
    addressNotes: booking.addressNotes,
    childrenCount: booking.childrenCount,
    withKrampus: booking.withKrampus,
    hidingPlace: booking.hidingPlace,
    notes: booking.notes,
    location: toLocation(booking),
    /** Driving minutes to the following visit (or back to the base after the last one). */
    driveToNextMinutes: row.driveToNext ?? null,
    /** The minutes are an air-line estimate, not the drive the Dispo planned with. */
    driveEstimated: false,
  };
}

type FahrtStop = ReturnType<typeof toFahrtStop>;

/**
 * Fills in the driving minutes the Dispo did not save (Dispos saved before they were stored):
 * estimated from the air-line distance, never via Azure Maps, because the teams reload the route
 * every minute.
 */
async function estimateMissingDrives(
  route: FahrtStop[],
  base: { lat: number; lon: number }
): Promise<void> {
  if (route.every((stop) => stop.driveToNextMinutes !== null)) return;
  const { minutes } = await getTravelMatrix([base, ...route.map((stop) => stop.location)], {
    estimateOnly: true,
  });
  route.forEach((stop, i) => {
    // Index 0 is the base, index i + 1 this visit; after the last visit back to the base
    if (stop.driveToNextMinutes !== null) return;
    stop.driveToNextMinutes = Math.round(minutes[i + 1][i + 1 < route.length ? i + 2 : 0]);
    stop.driveEstimated = true;
  });
}

/**
 * GET: the routes of all teams of a day as saved in the Dispo, for the teams on their way.
 * Only visits of bookings that are still confirmed on this day are listed; the others are
 * counted, so the team knows the Dispo is out of date.
 */
export async function GetInternNikolausFahrtEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  const requested = readDateParam(request);
  const access = await readAsNikolausStaff(
    request,
    async () =>
      requested
        ? Promise.all([
            getBookingsOfDay(requested),
            getDispoRows(requested),
            getTeamMembers(requested),
            getTeamNames(),
          ])
        : null,
    getNikolausSettings
  );
  if (isNikolausStaffError(access)) return access;
  const { config, data } = access;

  const date = readDate(request, config);
  if (!date || !data) return NOT_FOUND;

  const [bookings, rows, members, teamNames] = data;
  const teams = withTeamNames(getNikolausTeams(date, config), teamNames[date]);
  const confirmed = new Map(confirmedOfDay(bookings, date).map((b) => [b.id, b]));

  const routes: Record<string, FahrtStop[]> = Object.fromEntries(
    teams.map((team) => [team.name, []])
  );
  const planned = new Set<string>();
  let dropped = 0;
  for (const row of rows) {
    const booking = confirmed.get(row.bookingId);
    const route = routes[row.team];
    if (!booking || !route || planned.has(row.bookingId)) {
      dropped++;
      continue;
    }
    planned.add(row.bookingId);
    route.push(toFahrtStop(row, booking));
  }
  for (const route of Object.values(routes)) route.sort((a, b) => a.order - b.order);

  // A saved drive leads to the visit that followed in the saved plan; when a visit dropped out
  // (cancelled, moved, deleted), its neighbour gets an estimate instead. The way back after the
  // last visit is always estimated: a deleted last visit leaves no row to tell it is gone
  for (const route of Object.values(routes)) {
    route.forEach((stop, i) => {
      const following = route[i + 1];
      if (!following || following.order !== stop.order + 1) stop.driveToNextMinutes = null;
    });
  }

  const { base } = config.area;
  await Promise.all(Object.values(routes).map((route) => estimateMissingDrives(route, base)));
  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: {
      date,
      teams,
      base,
      dispoSaved: rows.length > 0,
      routes,
      members: Object.fromEntries(
        Object.entries(members).map(([team, list]) => [
          team,
          list.map((member) => ({ name: member.name, role: member.role })),
        ])
      ),
      unplannedCount: [...confirmed.keys()].filter((id) => !planned.has(id)).length,
      droppedCount: dropped,
    },
  };
}

/**
 * POST: checks off a visit of a day (or undoes it). The time is taken from the server, so it
 * does not depend on the clock of the phone.
 */
export const NikolausFahrtVisit = staffHandler(
  'nikolaus-fahrt',
  async (request) => {
    const date = readDate(request, await getRequestSettings(request));
    if (!date) return NOT_FOUND;

    const input = validateDispoVisit(await readJsonBody(request));
    const [bookings, rows] = await Promise.all([getBookingsOfDay(date), getDispoRows(date)]);
    const row = rows.find((r) => r.bookingId === input.bookingId);
    // Like the GET: only visits of bookings still confirmed on this day
    const confirmed = confirmedOfDay(bookings, date).find((b) => b.id === input.bookingId);
    if (!row || !confirmed) return NOT_FOUND;
    if (confirmed.slotKey !== input.slotKey) throw new NikolausStateConflictError();

    const visitedAt = input.visited ? new Date().toISOString() : '';
    const saved = await setDispoVisited(row, input.visited, visitedAt, input);
    return ok({
      bookingId: row.bookingId,
      visited: saved.visited,
      visitedAt: getVisitedTime(saved.visitedAt),
      visitVersion: getDispoVisitVersion(saved),
    });
  },
  { gate: nikolausGate }
);

const defaultHandler = publicHandler(GetInternNikolausFahrtEndpoint);
export default defaultHandler;

app.http('internNikolausFahrt', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/fahrt',
  handler: defaultHandler,
});

app.http('internPflegeNikolausFahrt', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-fahrt',
  handler: NikolausFahrtVisit,
});
