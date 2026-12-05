/**
 * Driving minutes from each visit of a planned route to the next one, as saved with the Dispo
 * for the Fahrt view. The last visit gets none: a deleted last visit leaves no row behind, so the
 * Fahrt view could not tell a saved way back from the drive to a family that is gone; it
 * estimates the way back instead. Shared with the web, so no imports.
 */

/** The parts of a planned route (`DispoRoute` in `nikolaus-dispo.ts`) the drives come from. */
interface PlannedRoute {
  stops: { id: string; driveMinutes: number }[];
}

/**
 * Minutes per stop of the route, in its order; `null` for the last one or when unknown.
 * @param routed Whether the drive between two visits (booking IDs) is a real driving time. Only
 *   those are saved: the Fahrt view tells the team when to be done from a saved drive, which an
 *   air-line estimate must not do.
 */
export function drivesToNext(
  route: PlannedRoute,
  routed: (from: string, to: string) => boolean
): (number | null)[] {
  return route.stops.map((stop, i) => {
    const following = route.stops[i + 1];
    if (!following || !routed(stop.id, following.id)) return null;
    const minutes = following.driveMinutes;
    return Number.isFinite(minutes) ? Math.min(600, Math.max(0, Math.round(minutes))) : null;
  });
}
