/**
 * Dispo for the Nikolausdienst: distributes the visits of one day to the teams and plans
 * each team's route.
 *
 * Shared between the API and the web frontend (imported via `web/src/lib/nikolausDispo.ts`),
 * so it must stay free of Node/browser specific APIs; it imports only its route, search and teams modules. The
 * frontend uses it to re-evaluate routes after manual changes and to recalculate without a
 * round trip.
 *
 * The families book a fixed slot, so the order of the visits is mostly given by time. What
 * is left to decide is which team takes which visit. Every route is simulated (drive, wait
 * for the slot, visit, drive on) and rated by driving time, delays and how evenly the work is
 * spread over the teams (`nikolaus-dispo-route.ts`); a local search with several seeded
 * restarts then looks for the cheapest distribution. With at most four teams
 * and a few dozen visits per day this takes only milliseconds.
 */

import { live, simulate } from './nikolaus-dispo-route';
import { bestInsertion, searchRoutes } from './nikolaus-dispo-search';

/**
 * Minutes every visit takes whatever the number of children: ringing, greeting, saying goodbye.
 * Base and minutes per child are fitted to the check-offs of the Nikolausaktion 2026 (25 visits,
 * mean error about zero): visits of two or three children took 15 to 21 minutes instead of the
 * 10 to 15 planned until then. Few visits had six or more children, so large families are least
 * certain. The same durations give the expected arrival that families see on their booking page.
 */
export const DISPO_BASE_VISIT_MINUTES = 12;

/** Minutes a visit takes per child on top of the base. */
export const DISPO_MINUTES_PER_CHILD = 2;

/** Longest duration of a visit: a family with many children does not get a longer visit. */
export const DISPO_MAX_VISIT_MINUTES = 35;


export interface DispoStop {
  /** Booking ID. */
  id: string;
  /** Start of the booked slot in minutes since midnight. */
  slotStart: number;
  /** End of the booked slot in minutes since midnight. */
  slotEnd: number;
  /** Expected duration of the visit in minutes. */
  duration: number;
}

export interface DispoProblem {
  stops: DispoStop[];
  /** Team names, e.g. `['A', 'B']`. */
  teams: string[];
  /**
   * Driving minutes between the base and the stops: index 0 is the base, index `i + 1` is
   * `stops[i]`. `travel[from][to]`.
   */
  travel: number[][];
  /** Team assignments that must be kept (booking ID → team), unless the team is forbidden. */
  fixed?: Record<string, string>;
  /**
   * Teams a stop must not go to (booking ID → teams), e.g. because a helper in that team has a
   * negative tag matching the family. A hard rule: it beats a fixed team, and the search finds
   * the best plan among the teams left. If it would leave no team at all, only the teams with
   * the smallest `conflicts` stay allowed.
   */
  forbidden?: Record<string, string[]>;
  /**
   * How bad a forbidden team is for a stop (booking ID → team → e.g. number of helpers with a
   * matching tag). Only decides when every team is forbidden; a missing value counts as 1.
   */
  conflicts?: Record<string, Record<string, number>>;
  /**
   * Visits already checked off on the visit day (booking ID → team and when the team left, in
   * minutes since midnight). They stay at the start of their team's route, in the order they
   * were checked off, and are never moved; the rest of the route starts where and when the team
   * left the last of them.
   */
  done?: Record<string, DispoDone>;
}

export interface DispoDone {
  team: string;
  /** When the team checked the visit off, i.e. left; unknown for old check-offs. */
  leftAt?: number;
  /** Exact time of the check-off (ms), for the order of check-offs within the same minute. */
  checkedOffAt?: number;
}

/** Ordered booking IDs per team. */
export type DispoAssignment = Record<string, string[]>;

export interface DispoPlannedStop {
  id: string;
  /** Minutes since midnight. */
  arrival: number;
  /** When the visit starts: at arrival, but not before the slot starts. */
  start: number;
  end: number;
  /** Driving minutes from the previous stop (or the base). */
  driveMinutes: number;
  /** Minutes after the start of the slot. */
  lateInSlot: number;
  /** Minutes after the end of the slot. */
  lateAfterSlot: number;
}

export interface DispoRoute {
  team: string;
  stops: DispoPlannedStop[];
  /** When the team leaves the base (minutes since midnight), `null` without stops. */
  departure: number | null;
  /** When the team is back at the base, `null` without stops. */
  returnTime: number | null;
  driveMinutes: number;
  cost: number;
}

export interface DispoPlan {
  routes: DispoRoute[];
  cost: number;
}

/** Duration of a visit for a number of children. */
export function visitMinutes(children: number): number {
  return Math.min(
    DISPO_MAX_VISIT_MINUTES,
    DISPO_BASE_VISIT_MINUTES + Math.max(0, Math.round(children)) * DISPO_MINUTES_PER_CHILD
  );
}

/** `HH:MM` → minutes since midnight. */
export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Minutes since midnight → `HH:MM` (rounded to full minutes). */
export function minutesToTime(total: number): string {
  const rounded = Math.round(total);
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Index of each stop in the travel matrix, by booking ID. */
function indexStops(problem: DispoProblem): Map<string, number> {
  return new Map(problem.stops.map((stop, i) => [stop.id, i]));
}

/** Routes of open stops → booking IDs per team, each after the team's checked-off visits. */
function toAssignment(routes: number[][], problem: DispoProblem): DispoAssignment {
  const { starts } = live(problem);
  const assignment: DispoAssignment = {};
  problem.teams.forEach((team, t) => {
    assignment[team] = [...starts[t].done, ...routes[t]].map((index) => problem.stops[index].id);
  });
  return assignment;
}

/** The open stops of each team in the given order; checked-off ones are left out. */
function openRoutes(problem: DispoProblem, assignment: DispoAssignment): number[][] {
  const index = indexStops(problem);
  const { isDone } = live(problem);
  return problem.teams.map((team) =>
    (assignment[team] ?? [])
      .map((id) => index.get(id))
      .filter((i): i is number => i !== undefined && !isDone[i])
  );
}

/**
 * Evaluates a given distribution: times, delays and driving per team. Checked-off visits come
 * first in their team's route, wherever the distribution lists them.
 */
export function evaluateDispo(problem: DispoProblem, assignment: DispoAssignment): DispoPlan {
  const { starts } = live(problem);
  const open = openRoutes(problem, assignment);
  const routes = problem.teams.map((team, t) => simulate(team, open[t], problem, starts[t]).route);
  return { routes, cost: routes.reduce((sum, route) => sum + route.cost, 0) };
}

/**
 * Calculates a distribution of all stops to the teams with as little driving and delay as
 * possible, spreading the work evenly over the teams where that costs little.
 */
export function solveDispo(problem: DispoProblem): DispoAssignment {
  if (problem.teams.length === 0) return {};
  return toAssignment(searchRoutes(problem), problem);
}

/**
 * Moves one stop to another team at its cheapest position after the team's checked-off visits,
 * leaving everything else as it is. Used for manual changes; a checked-off visit stays.
 */
export function moveStop(
  problem: DispoProblem,
  assignment: DispoAssignment,
  id: string,
  team: string
): DispoAssignment {
  const stopIndex = indexStops(problem).get(id);
  const to = problem.teams.indexOf(team);
  const { starts, isDone } = live(problem);
  if (stopIndex === undefined || to < 0 || isDone[stopIndex]) return assignment;

  const routes = openRoutes(problem, assignment).map((order) =>
    order.filter((other) => other !== stopIndex)
  );
  const { position } = bestInsertion(routes[to], stopIndex, problem, starts[to]);
  routes[to].splice(position, 0, stopIndex);
  return toAssignment(routes, problem);
}
