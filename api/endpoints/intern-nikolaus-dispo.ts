import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { z } from 'zod';
import type { DispoRow } from '../lib/nikolaus-dispo-list';
import { isBlocking } from '../lib/nikolaus-booking-rows';
import { getBookingsOfDay, getFamilyNames } from '../lib/nikolaus-bookings-day';
import type { NikolausBooking } from '../lib/nikolaus-booking-rows';
import { getNikolausTeams } from '../lib/nikolaus-config';
import { dispoLock, getNikolausSettings } from '../lib/nikolaus-settings';
import {
  getRequestSettings,
  isNikolausStaffError,
  readAsNikolausStaff,
  requireNikolausStaff,
  nikolausGate,
} from '../lib/nikolaus-staff';
import {
  DISPO_BASE_VISIT_MINUTES,
  DISPO_MAX_VISIT_MINUTES,
  DISPO_MINUTES_PER_CHILD,
} from '../lib/nikolaus-dispo';
import { DISPO_BUFFER_MINUTES } from '../lib/nikolaus-dispo-route';
import { getVisitedTime } from '../lib/nikolaus-visit-time';
import { getDispoRows, getDispoVersion, saveDispo } from '../lib/nikolaus-dispo-list';
import { toLocation, toStaffBooking } from '../lib/nikolaus-api';
import { getRoutePath, getTravelMatrix } from '../lib/travel-times';
import type { TravelMatrix } from '../lib/travel-times';
import { inTransaction, lockResource } from '../lib/db';
import {
  confirmedOfDay,
  departureOf,
  getTeamMembers,
  readDate,
  readDateParam,
} from '../lib/nikolaus-day';
import { validateDispoSave } from '../lib/validation/nikolaus-dispo';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { publicHandler, staffHandler } from '../lib/handler';
import { getDayLock, setDayLock } from '../lib/nikolaus-day-lock';
import { getTeamNames, withTeamNames } from '../lib/nikolaus-team-names';
import { drivesFromTravel, writeDrives } from '../lib/nikolaus-dispo-drive-fill';
import { assertDayLockable } from '../lib/nikolaus-day-lock-check';
import { getPrincipalFirstName } from '../lib/staff-auth';

/** Upper limit of stops per request, far above a real evening. */
const MAX_ROUTE_STOPS = 200;

/** The booking IDs per team in route order; only the teams of the day are accepted. */
function routesSchema(teams: string[]) {
  return z
    .record(z.string(), z.array(z.string()).max(MAX_ROUTE_STOPS))
    .refine((routes) => Object.keys(routes).every((team) => teams.includes(team)));
}

/** Only the fields the Dispo page needs; the rest of a row stays on the server. */
function toClientRow(row: DispoRow) {
  return {
    bookingId: row.bookingId,
    team: row.team,
    order: row.order,
    slotKey: row.slotKey,
    plannedArrival: row.plannedArrival,
    fixed: row.fixed,
    visited: row.visited,
    visitedAt: getVisitedTime(row.visitedAt),
    // Exact time, so the Dispo knows the order of check-offs within the same minute
    checkedOffAt: row.visitedAt,
  };
}

/**
 * Fills in the drives of a Dispo saved before they were stored, from the driving times the page
 * loads anyway, so the route can say when to be done. Only real driving times between located
 * visits: an estimate stays empty, and the route keeps calling it rough. Under the lock of the
 * day's Dispo, only while the plan is the one read and the Nikolausdienst is not in maintenance;
 * the plan itself stays as it is, and a failure only costs the drives.
 */
async function fillMissingDrives(
  date: string,
  rows: DispoRow[],
  stops: NikolausBooking[],
  travel: TravelMatrix
): Promise<void> {
  if (travel.source !== 'route' || rows.every((row) => row.driveToNext != null)) return;
  const located = stops.filter((stop) => toLocation(stop) !== null).map((stop) => stop.id);
  const drives = drivesFromTravel(
    rows,
    stops.map((stop) => stop.id),
    travel.minutes,
    new Set(located)
  );
  for (const row of rows) if (row.driveToNext != null) drives.delete(row.bookingId);
  if (drives.size === 0) return;
  try {
    const written = await inTransaction(async (trx) => {
      await lockResource(trx, dispoLock(date));
      if ((await getNikolausSettings(trx)).maintenance) return false;
      // Another plan saved meanwhile has other neighbours
      if (getDispoVersion(await getDispoRows(date, trx)) !== getDispoVersion(rows)) return false;
      await writeDrives(date, drives, true, trx);
      return true;
    });
    if (written) for (const row of rows) row.driveToNext ??= drives.get(row.bookingId) ?? null;
  } catch (error: unknown) {
    console.warn('[nikolaus] drives of the Dispo not filled in', error);
  }
}

/**
 * GET: everything the Dispo page needs for one day – the confirmed bookings, the driving
 * times between them and the saved Dispo. The distribution itself is calculated in the
 * browser (`lib/nikolaus-dispo.ts`), so changes by hand are rated instantly.
 */
export async function GetInternNikolausDispoEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  const requested = readDateParam(request);
  const access = await readAsNikolausStaff(request, async (active) => {
    if (!requested) return null;
    const bookings = getBookingsOfDay(requested);
    // The driving times start with the bookings, while the Dispo and the Einteilung still load
    const travel = Promise.all([active, bookings]).then(([config, list]) => {
      const day = readDate(request, config) ? confirmedOfDay(list, requested) : [];
      return getTravelMatrix([config.area.base, ...day.map((b) => toLocation(b))], {
        departAt: departureOf(config, requested),
      });
    });
    return Promise.all([
      bookings,
      getDispoRows(requested),
      getTeamMembers(requested),
      travel,
      getDayLock(requested),
      getTeamNames(),
    ]);
  });
  if (isNikolausStaffError(access)) return access;
  const { config, data } = access;

  const date = readDate(request, config);
  if (!date || !data) return NOT_FOUND;

  const now = new Date();
  const [bookings, rows, members, travel, lock, teamNames] = data;
  const stops = confirmedOfDay(bookings, date);
  await fillMissingDrives(date, rows, stops, travel);
  // The day's bookings do not hold a row whose booking moved to another day
  const onDay = new Map(bookings.map((b) => [b.id, b.familyName]));
  const elsewhere = await getFamilyNames(
    rows.filter((row) => !onDay.has(row.bookingId)).map((row) => row.bookingId)
  );
  const pending = bookings.filter(
    (b) => b.status === 'Ausstehend' && b.slotKey.startsWith(`${date}T`) && isBlocking(b, now)
  ).length;

  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: {
      date,
      teams: withTeamNames(getNikolausTeams(date, config), teamNames[date]),
      baseVisitMinutes: DISPO_BASE_VISIT_MINUTES,
      bufferMinutes: DISPO_BUFFER_MINUTES,
      minutesPerChild: DISPO_MINUTES_PER_CHILD,
      maxVisitMinutes: DISPO_MAX_VISIT_MINUTES,
      stops: stops.map((b) => toStaffBooking(b, now)),
      travel: travel.minutes,
      travelSource: travel.source,
      // A saved row may belong to a booking that left the day; the page still names the family
      rows: rows.map((row) => ({
        ...toClientRow(row),
        familyName: onDay.get(row.bookingId) ?? elsewhere.get(row.bookingId) ?? null,
      })),
      version: getDispoVersion(rows),
      pendingCount: pending,
      members,
      lock,
    },
  };
}

/** PUT: saves the Dispo of a day. Answers with the saved rows and their new version. */
export const NikolausDispoSave = staffHandler(
  'nikolaus-dispo',
  async (request) => {
    const config = await getRequestSettings(request);
    const date = readDate(request, config);
    if (!date) return NOT_FOUND;

    const bookings = await getBookingsOfDay(date);
    const bookingSlots = new Map(confirmedOfDay(bookings, date).map((b) => [b.id, b.slotKey]));
    const teams = getNikolausTeams(date, config).map((team) => team.name);
    const input = validateDispoSave(await readJsonBody(request), teams, bookingSlots);

    await saveDispo(date, input.entries, input.version, input.done);
    const rows = await getDispoRows(date);
    return ok({ rows: rows.map(toClientRow), version: getDispoVersion(rows) });
  },
  { gate: nikolausGate }
);

/**
 * PUT: locks (`{ locked: true, version }` with the version of the Dispo shown) or unlocks a whole
 * visit day. Answers with the lock.
 */
export const NikolausDispoLock = staffHandler(
  'nikolaus-dispo',
  async (request, _context, principal) => {
    const config = await getRequestSettings(request);
    const date = readDate(request, config);
    if (!date) return NOT_FOUND;
    const body = await readJsonBody(request);
    // Locking names the Dispo the leader has seen, so a plan changed meanwhile is not frozen
    const parsed = z
      .object({
        locked: z.boolean({ error: 'Bitte gib an, ob der Tag gesperrt sein soll.' }),
        version: z.string({ error: 'Bitte lade die Dispo neu.' }).optional(),
      })
      .safeParse(body);
    if (!parsed.success || (parsed.data.locked && parsed.data.version === undefined)) {
      return errorResponse(400, 'INVALID', 'Bitte gib an, ob der Tag gesperrt sein soll.');
    }
    const { locked, version = '' } = parsed.data;
    const lock = await setDayLock(
      date,
      locked,
      getPrincipalFirstName(principal),
      new Date(),
      (trx) => assertDayLockable(trx, date, version)
    );
    return ok({ lock });
  },
  { gate: nikolausGate }
);

/**
 * POST: the course of each team's route along the roads, for the map only. The body names the
 * booking IDs per team in route order; the coordinates are taken from the bookings, so the
 * endpoint cannot be used to route arbitrary places. Teams without a result get `null`.
 */
export async function GetInternNikolausDispoRoutesEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  const access = await requireNikolausStaff(request);
  if (isNikolausStaffError(access)) return access;
  const { config } = access;

  const date = readDate(request, config);
  if (!date) return NOT_FOUND;

  const body = await readJsonBody(request);
  const teams = getNikolausTeams(date, config).map((team) => team.name);
  const parsed = routesSchema(teams).safeParse(body?.routes);
  if (!parsed.success) {
    return errorResponse(400, 'INVALID', 'Die Routen sind ungültig.');
  }
  const routes = parsed.data;

  const locations = new Map(
    confirmedOfDay(await getBookingsOfDay(date), date).map((b) => [b.id, toLocation(b)])
  );
  const { base } = config.area;
  const entries = await Promise.all(
    Object.entries(routes).map(async ([team, ids]) => {
      const stops = ids.flatMap((id) => {
        const location = locations.get(id);
        return location ? [{ lat: location.lat, lon: location.lon }] : [];
      });
      const path = stops.length > 0 ? await getRoutePath([base, ...stops, base]) : null;
      return [team, path] as const;
    })
  );

  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: { paths: Object.fromEntries(entries) },
  };
}

export const NikolausDispoRoutes = publicHandler(GetInternNikolausDispoRoutesEndpoint);

const defaultHandler = publicHandler(GetInternNikolausDispoEndpoint);
export default defaultHandler;

app.http('internNikolausDispo', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/dispo',
  handler: defaultHandler,
});

app.http('internNikolausDispoRoutes', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/dispo/routes',
  handler: NikolausDispoRoutes,
});

app.http('internPflegeNikolausDispo', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-dispo',
  handler: NikolausDispoSave,
});

app.http('internPflegeNikolausDispoLock', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-dispo/sperre',
  handler: NikolausDispoLock,
});
