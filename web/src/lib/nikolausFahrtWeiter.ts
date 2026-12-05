import { minutesToTime, timeToMinutes } from './nikolausDispo';
import type { StaffNikolausFahrtStop } from './types/nikolausStaff';

/** The way on from the current visit: where to, how long the drive and when to set off. */
export interface FahrtWeiter {
  /** „Familie Müller“ or the name of the base. */
  to: string;
  /** Driving minutes, `null` when unknown. */
  driveMinutes: number | null;
  /** `HH:MM` to be done by to reach the next visit at its planned time; only to a family. */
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
  const following = stops[index + 1];
  if (!following) return { to: baseName, driveMinutes: drive, doneBy: null, late: false };
  if (following.visited) return null;
  const doneBy =
    drive !== null && following.plannedArrival
      ? minutesToTime(timeToMinutes(following.plannedArrival) - drive)
      : null;
  return {
    to: `Familie ${following.familyName}`,
    driveMinutes: drive,
    doneBy,
    late: doneBy !== null && now !== null && timeToMinutes(now) > timeToMinutes(doneBy),
  };
}
