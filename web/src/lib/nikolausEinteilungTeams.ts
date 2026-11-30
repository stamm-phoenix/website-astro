import { KITCHEN } from './nikolausEinteilung';
import type { EinteilungDay } from './nikolausEinteilung';
import type { StaffNikolausEinteilungRow } from './types/nikolausStaff';

/**
 * Saved posts whose team or day the Steuerung no longer offers, e.g. after one team less on a
 * day. The persons are free again and have to be told about their new post.
 */
export function strandedRows<Row extends Pick<StaffNikolausEinteilungRow, 'date' | 'team'>>(
  rows: Row[],
  days: Pick<EinteilungDay, 'date' | 'teams'>[]
): Row[] {
  const teams = new Map(days.map((day) => [day.date, day.teams]));
  return rows.filter((row) => {
    const offered = teams.get(row.date);
    return !offered || (row.team !== KITCHEN && !offered.includes(row.team));
  });
}
