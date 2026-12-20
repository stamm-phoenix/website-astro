import type { LatLon } from './nikolausDispoMap';

/** Visits closer together than this share a spot on the map and are fanned out. */
export const SPREAD_METERS = 25;
/** Size of the tap area of a marker in pixels. */
const TARGET = 44;

function meters(a: LatLon, b: LatLon): number {
  const north = (a[0] - b[0]) * 111_320;
  const east = (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(north, east);
}

/**
 * Pixel offsets (`[x, y]`, from the true position) per ID, so that markers of nearby visits
 * (several families in one house, two teams at one door) do not cover each other. A visit
 * alone keeps `[0, 0]`; a group is placed on a circle just wide enough for the tap areas.
 */
export function spreadOffsets(
  items: { id: string; position: LatLon }[]
): Map<string, [number, number]> {
  const offsets = new Map<string, [number, number]>();
  const groups: { id: string; position: LatLon }[][] = [];
  for (const item of items) {
    const group = groups.find((members) =>
      members.some((member) => meters(member.position, item.position) <= SPREAD_METERS)
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  for (const group of groups) {
    if (group.length === 1) {
      offsets.set(group[0].id, [0, 0]);
      continue;
    }
    const radius = Math.max(TARGET / 2, TARGET / 2 / Math.sin(Math.PI / group.length));
    group.forEach((item, i) => {
      const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
      offsets.set(item.id, [
        Math.round(radius * Math.cos(angle)),
        Math.round(radius * Math.sin(angle)),
      ]);
    });
  }
  return offsets;
}
