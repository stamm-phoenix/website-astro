import { KITCHEN } from './nikolausEinteilung';
import type { EinteilungDay } from './nikolausEinteilung';
import type { StaffNikolausEinteilungRow } from './types/nikolausStaff';

/**
 * Saved posts whose team or day the Steuerung no longer offers, e.g. after one team less on a
 * day. They are left out of the draft, whatever their date, so the Einteilung stays saveable.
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

/**
 * The stranded posts from `today` on: their persons have to be told about their new post.
 * Past days, such as last season's Einteilung, are only dropped.
 */
export function strandedAhead<Row extends Pick<StaffNikolausEinteilungRow, 'date'>>(
  stranded: Row[],
  today: string
): Row[] {
  return stranded.filter((row) => row.date >= today);
}
