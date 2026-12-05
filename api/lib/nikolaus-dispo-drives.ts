/**
 * Driving minutes from each visit of a planned route to the next one, as saved with the Dispo
 * for the Fahrt view. The last visit gets none: a deleted last visit leaves no row behind, so the
 * Fahrt view could not tell a saved way back from the drive to a family that is gone; it
 * estimates the way back instead. Shared with the web, so no imports.
 */

/** The parts of a planned route (`DispoRoute` in `nikolaus-dispo.ts`) the drives come from. */
interface PlannedRoute {
  stops: { driveMinutes: number }[];
}

/** Minutes per stop of the route, in its order; `null` for the last one or when unknown. */
export function drivesToNext(route: PlannedRoute): (number | null)[] {
  return route.stops.map((_, i) => {
    const minutes = route.stops[i + 1]?.driveMinutes;
    return minutes === undefined || !Number.isFinite(minutes)
      ? null
      : Math.min(600, Math.max(0, Math.round(minutes)));
  });
}
