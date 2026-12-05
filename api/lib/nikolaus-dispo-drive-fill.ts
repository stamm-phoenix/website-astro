import { getDb } from './db';
import type { Db } from './db';

/**
 * Filling in the driving minutes of a saved Dispo (`drive_to_next`) without touching the plan:
 * for Dispos saved before the drives were stored, and when the same plan is saved again. The
 * drives belong to no plan version and are no change of a locked day, because order, teams and
 * times stay as they are.
 */

interface SavedRow {
  bookingId: string;
  team: string;
  order: number;
}

/**
 * The drive from each saved visit to the next one of its team (orders `n` and `n + 1`), taken
 * from the driving times of the day. `travel` is indexed like the Dispo page: 0 is the base,
 * `i + 1` is `stopIds[i]`. Visits whose next one is gone or unknown get none, and with `located`
 * only drives between visits whose address was found.
 */
export function drivesFromTravel(
  rows: SavedRow[],
  stopIds: string[],
  travel: number[][],
  located?: ReadonlySet<string>
): Map<string, number> {
  const index = new Map(stopIds.map((id, i) => [id, i + 1]));
  const byPlace = new Map(rows.map((row) => [`${row.team}|${row.order}`, row]));
  const drives = new Map<string, number>();
  for (const row of rows) {
    const next = byPlace.get(`${row.team}|${row.order + 1}`);
    const from = index.get(row.bookingId);
    if (located && !(located.has(row.bookingId) && next && located.has(next.bookingId))) continue;
    const to = next && index.get(next.bookingId);
    const minutes = from !== undefined && to !== undefined ? travel[from]?.[to] : undefined;
    if (minutes !== undefined && Number.isFinite(minutes)) {
      drives.set(row.bookingId, Math.min(600, Math.max(0, Math.round(minutes))));
    }
  }
  return drives;
}

/**
 * Writes drives into the saved rows of a day.
 * @param onlyMissing Leaves drives already saved alone (filling in from the driving times).
 */
export async function writeDrives(
  date: string,
  drives: Map<string, number>,
  onlyMissing: boolean,
  db: Db = getDb()
): Promise<void> {
  for (const [bookingId, minutes] of drives) {
    let query = db
      .updateTable('nikolaus.dispo_visit')
      .set({ drive_to_next: minutes })
      .where('date', '=', date)
      .where('booking_id', '=', Number(bookingId));
    query = onlyMissing
      ? query.where('drive_to_next', 'is', null)
      : query.where((eb) =>
          eb.or([eb('drive_to_next', 'is', null), eb('drive_to_next', '<>', minutes)])
        );
    await query.execute();
  }
}
