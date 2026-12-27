import type { LatLon } from './nikolausDispoMap';

/** Visits closer together than this share a spot on the map and are fanned out. */
export const SPREAD_METERS = 25;
/** Size of the tap area of a marker in pixels. */
const TARGET = 44;

function isNearby(a: LatLon, b: LatLon): boolean {
  const north = (a[0] - b[0]) * 111_320;
  if (Math.abs(north) > SPREAD_METERS) return false;
  const east = (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(north, east) <= SPREAD_METERS;
}

/** Where a marker is drawn: a map position and a pixel offset from it. */
export interface MarkerSpot {
  position: LatLon;
  offset: [number, number];
}

/**
 * The spot of each marker, so that markers of nearby visits (several families in one house, two
 * teams at one door) do not cover each other. A visit alone stays at its position; a group is
 * placed on a circle around the centre of the group, just wide enough for the tap areas, so no
 * two markers share a pixel at any zoom.
 */
export function spreadOffsets(items: { id: string; position: LatLon }[]): Map<string, MarkerSpot> {
  const offsets = new Map<string, MarkerSpot>();
  const groups: { id: string; position: LatLon }[][] = [];
  visit: for (const item of items) {
    for (const group of groups) {
      for (const member of group) {
        if (isNearby(member.position, item.position)) {
          group.push(item);
          continue visit;
        }
      }
    }
    groups.push([item]);
  }
  for (const group of groups) {
    if (group.length === 1) {
      offsets.set(group[0].id, { position: group[0].position, offset: [0, 0] });
      continue;
    }
    const centre: LatLon = [
      group.reduce((sum, item) => sum + item.position[0], 0) / group.length,
      group.reduce((sum, item) => sum + item.position[1], 0) / group.length,
    ];
    const radius = Math.max(TARGET / 2, TARGET / 2 / Math.sin(Math.PI / group.length));
    group.forEach((item, i) => {
      const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
      offsets.set(item.id, {
        position: centre,
        offset: [Math.round(radius * Math.cos(angle)), Math.round(radius * Math.sin(angle))],
      });
    });
  }
  return offsets;
}
