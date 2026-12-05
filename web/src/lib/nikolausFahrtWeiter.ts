import { minutesToTime, timeToMinutes } from './nikolausDispo';
import type { StaffNikolausFahrtStop } from './types/nikolausStaff';

/** The way on from the current visit: where to, how long the drive and when to set off. */
export interface FahrtWeiter {
  /** Name of the next family, `null` for the way back to the base. */
  family: string | null;
  /** Name of the base, for the way back. */
  base: string;
  /** Driving minutes, `null` when unknown. */
  driveMinutes: number | null;
  /** Only an air-line estimate, not the drive the Dispo planned with. */
  estimated: boolean;
  /**
   * `HH:MM` to be done by to reach the next visit at its planned time; only to a family and only
   * with the planned drive to a visit that was not moved, because an estimate or the old time of
   * a moved visit could promise time the plan does not have.
   */
  doneBy: string | null;
  /** `doneBy` has already passed (only on the visit day). */
  late: boolean;
}

/**
 * The way on after the visit at `index`: to the next visit of the route, or back to the base
 * after the last one. `null` when the next visit in the route is already checked off, because
 * the drive is only known to the next visit in the route.
 * @param now Current time `HH:MM` on the visit day, otherwise `null`.
 */
export function fahrtWeiter(
  stops: StaffNikolausFahrtStop[],
  index: number,
  baseName: string,
  now: string | null
): FahrtWeiter | null {
  const stop = stops[index];
  if (!stop) return null;
  const drive = stop.driveToNextMinutes ?? null;
  const estimated = stop.driveEstimated === true;
  const following = stops[index + 1];
  if (!following) {
    return {
      family: null,
      base: baseName,
      driveMinutes: drive,
      estimated,
      doneBy: null,
      late: false,
    };
  }
  if (following.visited) return null;
  const doneBy =
    // A moved family keeps the arrival of the old plan, so no time from it
    drive !== null && !estimated && !following.moved && following.plannedArrival
      ? minutesToTime(timeToMinutes(following.plannedArrival) - drive)
      : null;
  return {
    family: following.familyName,
    base: baseName,
    driveMinutes: drive,
    estimated,
    doneBy,
    late: doneBy !== null && now !== null && timeToMinutes(now) > timeToMinutes(doneBy),
  };
}
