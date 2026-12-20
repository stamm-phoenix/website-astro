import type {
  AnwesenheitChild,
  AnwesenheitMeeting,
  AnwesenheitStatus,
  AnwesenheitTermin,
} from '../../../api/lib/anwesenheit-model';

/** Weekday of a Gruppenstunde as written in the list („Freitags“), Monday = 1 … Sunday = 7. */
const WEEKDAY_NUMBERS: Record<string, number> = {
  montags: 1,
  dienstags: 2,
  mittwochs: 3,
  donnerstags: 4,
  freitags: 5,
  samstags: 6,
  sonntags: 7,
};

/**
 * The most recent date (`YYYY-MM-DD`) on the weekday of the Gruppenstunde, today included;
 * `today` if the weekday is unknown.
 */
export function suggestedDate(weekday: string, today: string): string {
  const target = WEEKDAY_NUMBERS[weekday.trim().toLowerCase()];
  if (target === undefined) return today;
  const date = new Date(`${today}T00:00:00Z`);
  const current = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - ((current - target + 7) % 7));
  return date.toISOString().slice(0, 10);
}

export interface MonthStats {
  /** `YYYY-MM` */
  month: string;
  /** Gruppenstunden that took place. */
  termine: number;
  cancelled: number;
  members: number;
  excused: number;
  guests: number;
}

/**
 * Termine of one Stufe summed up per month, newest month first. Cancelled Gruppenstunden are
 * counted apart, so they do not lower the average.
 */
export function monthlyStats(meetings: AnwesenheitMeeting[], stufe: string): MonthStats[] {
  const months = new Map<string, MonthStats>();
  for (const meeting of meetings) {
    if (meeting.stufe !== stufe) continue;
    const month = meeting.date.slice(0, 7);
    const entry = months.get(month) ?? {
      month,
      termine: 0,
      cancelled: 0,
      members: 0,
      excused: 0,
      guests: 0,
    };
    if (meeting.cancelled) {
      entry.cancelled += 1;
    } else {
      entry.termine += 1;
      entry.members += meeting.members;
      entry.excused += meeting.excused;
      entry.guests += meeting.guests;
    }
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** Average children per Gruppenstunde that took place; `0` for a month without one. */
export function averageMembers(stats: MonthStats): number {
  return stats.termine === 0 ? 0 : stats.members / stats.termine;
}

/** What a child's choice shows: a status, or `offen` while nothing is recorded for the Termin. */
export type AnwesenheitAnsicht = AnwesenheitStatus | 'offen';

/**
 * Whether nobody was recorded yet at a Termin that can be edited. A child nobody touched is shown
 * as „Abwesend“ too, so only `markedAbsent` tells a Termin nobody came to from an unrecorded one.
 */
export function nothingRecorded(
  termin: Pick<
    AnwesenheitTermin,
    | 'editable'
    | 'cancelled'
    | 'markedAbsent'
    | 'children'
    | 'guests'
    | 'anonymized'
    | 'anonymizedExcused'
    | 'anonymizedGuests'
  >
): boolean {
  return (
    termin.editable &&
    !termin.cancelled &&
    !termin.markedAbsent &&
    termin.children.every((child) => child.status === 'abwesend') &&
    termin.guests.length === 0 &&
    termin.anonymized === 0 &&
    termin.anonymizedExcused === 0 &&
    termin.anonymizedGuests === 0
  );
}

/** The choice shown for a child; a child nobody touched yet stays open while nothing is recorded. */
export function shownStatus(
  child: Pick<AnwesenheitChild, 'id' | 'status'>,
  unrecorded: boolean,
  touched: readonly string[]
): AnwesenheitAnsicht {
  return unrecorded && !touched.includes(child.id) ? 'offen' : child.status;
}
