import { createResource } from './resource.svelte';
import type {
  StaffNikolausEinteilungData,
  StaffNikolausEinteilungRow,
  StaffNikolausHelfendeData,
  StaffNikolausStufenData,
} from './types/nikolausStaff';

const helfende = createResource<StaffNikolausHelfendeData>('/intern/nikolaus/helfende');
const einteilung = createResource<StaffNikolausEinteilungData>('/intern/nikolaus/einteilung');
const stufen = createResource<StaffNikolausStufenData>('/intern/nikolaus/stufen-abgleich', {
  idle: true,
});

export const helfendeStore = helfende.state;
export const einteilungStore = einteilung.state;
/** Only loaded when the Stufen-Abgleich is started. */
export const stufenStore = stufen.state;

/** Loads all helpers with the tags in use and the configured days. */
export function fetchHelfende(): Promise<void> {
  return helfende.load({ force: true });
}

/** Loads helpers, days with the family tags per team and the saved Einteilung. */
export function fetchEinteilung(): Promise<void> {
  return einteilung.load({ force: true });
}

/** Compares bookings with the CampFlow member list and helpers with the Leitende list. */
export function fetchStufen(): Promise<void> {
  return stufen.load({ force: true });
}

/**
 * Persons whose post fell away with a team the Steuerung removed, to be told about their new
 * post. Kept outside the Einteilung, so switching the tabs after saving does not lose them;
 * a further removal adds to them. Cleared when the Einteilung is reloaded.
 */
export const einteilungToTell = $state<{ rows: StaffNikolausEinteilungRow[] }>({ rows: [] });

/** Adds posts that fell away; one entry per person and day. */
export function addToTell(rows: StaffNikolausEinteilungRow[]): void {
  const key = (row: StaffNikolausEinteilungRow): string => `${row.date}|${row.personId}`;
  const known = einteilungToTell.rows.map(key);
  const added = rows.filter((row) => !known.includes(key(row)));
  if (added.length > 0) einteilungToTell.rows = [...einteilungToTell.rows, ...added];
}
