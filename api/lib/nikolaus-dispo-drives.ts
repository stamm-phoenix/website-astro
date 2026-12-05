/**
 * Driving minutes from each visit of a planned route to the next one, and from the last one back
 * to the base, as saved with the Dispo for the Fahrt view. Shared with the web, so no imports.
 */

/** The parts of a planned route (`DispoRoute` in `nikolaus-dispo.ts`) the drives come from. */
interface PlannedRoute {
  stops: { driveMinutes: number; end: number }[];
  returnTime: number | null;
}

/** Minutes per stop of the route, in its order; `null` where they are not known. */
export function drivesToNext(route: PlannedRoute): (number | null)[] {
  return route.stops.map((stop, i) => {
    const following = route.stops[i + 1];
    const minutes = following
      ? following.driveMinutes
      : route.returnTime !== null
        ? route.returnTime - stop.end
        : null;
    return minutes === null || !Number.isFinite(minutes)
      ? null
      : Math.min(600, Math.max(0, Math.round(minutes)));
  });
}
