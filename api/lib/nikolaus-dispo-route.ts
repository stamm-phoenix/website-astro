/**
 * Simulation and cost of one team's route in the Dispo (`nikolaus-dispo.ts`). Shared with the
 * web frontend like the Dispo itself, so it stays free of Node/browser specific APIs.
 */

import type { DispoDone, DispoPlannedStop, DispoProblem, DispoRoute } from './nikolaus-dispo';

/** Cost per minute a team arrives after the start of the booked slot. */
const COST_LATE_IN_SLOT = 3;
/** Cost per minute a team arrives after the end of the booked slot. */
const COST_LATE_AFTER_SLOT = 25;
/** Cost per minute of driving (including the way back to the base). */
const COST_DRIVING = 1;
/**
 * Cost per squared minute of work of a team (driving and visiting, not waiting). Squaring makes
 * the same minute cost more in a busy team than in a quiet one, so the search spreads the
 * evening fairly when that costs little driving or delay: at a gap of 100 minutes between two
 * teams, moving one minute of work is worth about one minute of extra driving.
 */
const COST_WORKLOAD = 0.005;

/** Cost of a team's total work in minutes. */
function workloadCost(work: number): number {
  return COST_WORKLOAD * work * work;
}

/** Order of two check-offs: by the exact time if both have it, else by the minute. */
function compareDone(a: DispoDone | undefined, b: DispoDone | undefined): number {
  if (a?.checkedOffAt !== undefined && b?.checkedOffAt !== undefined) {
    return a.checkedOffAt - b.checkedOffAt;
  }
  return (a?.leftAt ?? -Infinity) - (b?.leftAt ?? -Infinity);
}

/** Where a team's route continues: after the visits it has already checked off. */
export interface TeamStart {
  /** Checked-off stops in the order they were checked off. */
  done: number[];
  /** Their planned course, with each visit ending when it was checked off. */
  planned: DispoPlannedStop[];
  /** Index in the travel matrix where the team is (0 = base). */
  position: number;
  /** When the team left the last checked-off stop; `null` before the first one. */
  time: number | null;
  departure: number | null;
  driveMinutes: number;
  /** Minutes of driving and visiting so far. */
  work: number;
}

export interface Live {
  starts: TeamStart[];
  /** Per stop: checked off, so not to be planned again. */
  isDone: boolean[];
}

const liveCache = new WeakMap<DispoProblem, Live>();

/** The checked-off visits of each team and where its route continues. */
export function live(problem: DispoProblem): Live {
  const cached = liveCache.get(problem);
  if (cached) return cached;
  const { stops, travel } = problem;
  const doneOf = (index: number): DispoDone | undefined => {
    const done = problem.done?.[stops[index].id];
    return done && problem.teams.includes(done.team) ? done : undefined;
  };
  const isDone = stops.map((_, index) => doneOf(index) !== undefined);

  const starts = problem.teams.map((team): TeamStart => {
    const done = stops
      .map((_, index) => index)
      .filter((index) => doneOf(index)?.team === team)
      .sort((a, b) => compareDone(doneOf(a), doneOf(b)));
    const planned: DispoPlannedStop[] = [];
    let position = 0;
    let time: number | null = null;
    let departure: number | null = null;
    let driveMinutes = 0;
    let work = 0;
    for (const index of done) {
      const stop = stops[index];
      const drive = travel[position][index + 1];
      const leftAt = doneOf(index)?.leftAt;
      // A visit ends when it is checked off, so the families' expected arrival (planned arrival
      // plus the team's delay at its last check-off) does not count the delay twice
      const start: number =
        leftAt !== undefined
          ? leftAt - stop.duration
          : Math.max(time === null ? stop.slotStart : time + drive, stop.slotStart);
      if (departure === null) departure = start - drive;
      planned.push({
        id: stop.id,
        arrival: start,
        start,
        end: start + stop.duration,
        driveMinutes: drive,
        lateInSlot: 0,
        lateAfterSlot: 0,
      });
      driveMinutes += drive;
      work += drive + stop.duration;
      time = start + stop.duration;
      position = index + 1;
    }
    return { done, planned, position, time, departure, driveMinutes, work };
  });

  const result = { starts, isDone };
  liveCache.set(problem, result);
  return result;
}

/** Simulates the open part of a route, after the visits the team has already checked off. */
export function simulate(
  team: string,
  order: number[],
  problem: DispoProblem,
  start: TeamStart
): { route: DispoRoute; cost: number } {
  const { stops, travel } = problem;
  const planned: DispoPlannedStop[] = [...start.planned];
  let cost = 0;
  let driveTotal = start.driveMinutes;
  let work = start.work;
  let position = start.position;
  let time = start.time ?? 0;
  let departure: number | null = start.departure;

  for (const index of order) {
    const stop = stops[index];
    const drive = travel[position][index + 1];
    // The team leaves the base just in time for its first visit
    if (departure === null) {
      departure = stop.slotStart - drive;
      time = departure;
    }
    const arrival = time + drive;
    const start = Math.max(arrival, stop.slotStart);
    const lateInSlot = Math.max(0, start - stop.slotStart);
    const lateAfterSlot = Math.max(0, start - stop.slotEnd);
    const end = start + stop.duration;

    planned.push({
      id: stop.id,
      arrival,
      start,
      end,
      driveMinutes: drive,
      lateInSlot,
      lateAfterSlot,
    });
    cost += drive * COST_DRIVING + lateInSlot * COST_LATE_IN_SLOT;
    cost += lateAfterSlot * COST_LATE_AFTER_SLOT;
    driveTotal += drive;
    work += drive + stop.duration;
    time = end;
    position = index + 1;
  }

  let returnTime: number | null = null;
  if (planned.length > 0) {
    const back = travel[position][0];
    driveTotal += back;
    cost += back * COST_DRIVING;
    returnTime = time + back;
    cost += workloadCost(work + back);
  }

  return {
    route: { team, stops: planned, departure, returnTime, driveMinutes: driveTotal, cost },
    cost,
  };
}

/**
 * Cost of the open part of a route, like `simulate` but without building the result. Evaluated
 * millions of times during the search, so it can leave out the stop at position `skip` and
 * insert the stop `insert` at position `at` (counted without the skipped one) without copying
 * arrays. Driving and delays of the checked-off visits before `start` cost the same in every
 * plan and are left out; their work still counts for the workload.
 */
export function routeCost(
  order: number[],
  problem: DispoProblem,
  start: TeamStart,
  skip = -1,
  insert = -1,
  at = -1
): number {
  const { stops, travel } = problem;
  let cost = 0;
  let position = start.position;
  let time = start.time ?? 0;
  let visited = start.done.length;
  let reduced = 0;
  let work = start.work;

  const visit = (index: number): void => {
    const stop = stops[index];
    const drive = travel[position][index + 1];
    if (visited === 0) time = stop.slotStart - drive;
    const start = Math.max(time + drive, stop.slotStart);
    cost += drive * COST_DRIVING;
    if (start > stop.slotStart) cost += (start - stop.slotStart) * COST_LATE_IN_SLOT;
    if (start > stop.slotEnd) cost += (start - stop.slotEnd) * COST_LATE_AFTER_SLOT;
    time = start + stop.duration;
    work += drive + stop.duration;
    position = index + 1;
    visited++;
  };

  for (let k = 0; k < order.length; k++) {
    if (k === skip) continue;
    if (reduced === at) visit(insert);
    visit(order[k]);
    reduced++;
  }
  if (insert >= 0 && at >= reduced) visit(insert);
  if (visited > 0) {
    const back = travel[position][0];
    cost += back * COST_DRIVING + workloadCost(work + back);
  }
  return cost;
}
