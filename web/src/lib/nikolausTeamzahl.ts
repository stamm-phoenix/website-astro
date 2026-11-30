import { ApiError, fetchApi, sendApi } from './api';
import { confirmAction } from './confirm';
import type { StaffNikolausSteuerung } from './types/nikolaus';

/** Result of writing the number of teams of a day into the Steuerung. */
export type ApplyTeamsResult =
  | { status: 'saved' }
  /** The day is no longer in the Steuerung. */
  | { status: 'missing' }
  /** Bookings or plans no longer fit and the user kept the old number. */
  | { status: 'declined' }
  /** Other conflicts appeared while the user was asked. */
  | { status: 'changed'; conflicts: string[] }
  /** Cannot be saved at all, e.g. a team that has already checked off visits. */
  | { status: 'blocked'; conflicts: string[] };

type Attempt =
  | { status: 'saved' | 'missing' }
  | { status: 'conflicts'; conflicts: string[] }
  | { status: 'blocked'; conflicts: string[] };

async function attempt(date: string, count: number, acceptConflicts: string[]): Promise<Attempt> {
  const current = await fetchApi<StaffNikolausSteuerung>('/intern/nikolaus/steuerung');
  // Someone may have removed the day meanwhile; then there is nothing to take over
  if (!current.settings.days.some((day) => day.date === date)) return { status: 'missing' };
  const settings = {
    ...current.settings,
    days: current.settings.days.map((day) => (day.date === date ? { ...day, teams: count } : day)),
  };
  try {
    await sendApi('PUT', '/intern/pflege/nikolaus-steuerung', {
      etag: current.etag,
      settings,
      ...(acceptConflicts.length ? { acceptConflicts } : {}),
    });
    return { status: 'saved' };
  } catch (error: unknown) {
    if (error instanceof ApiError && error.fields?.conflicts) {
      const conflicts = error.fields.conflicts.split('\n');
      if (error.code === 'SETTINGS_CONFLICT') return { status: 'conflicts', conflicts };
      if (error.code === 'SETTINGS_BLOCKED') return { status: 'blocked', conflicts };
    }
    throw error;
  }
}

/**
 * Writes the number of teams of a day into the Steuerung. If bookings or plans no longer fit,
 * e.g. one team less on a fully booked day, the user is asked whether to take it over anyway;
 * the bookings are then moved after talking to the families.
 */
export async function applyTeamCount(
  date: string,
  count: number,
  label: { teams: string; day: string }
): Promise<ApplyTeamsResult> {
  const first = await attempt(date, count, []);
  if (first.status !== 'conflicts') return first;
  const accept = await confirmAction({
    title: `Trotzdem ${label.teams} am ${label.day} anbieten?`,
    message:
      'Das passt nicht zu vorhandenen Daten. Danach verlegst du die Anmeldungen nach Absprache mit den Familien und planst die Dispo neu.',
    items: first.conflicts,
    confirmLabel: 'Trotzdem übernehmen',
    tone: 'danger',
  });
  if (!accept) return { status: 'declined' };
  const second = await attempt(date, count, first.conflicts);
  return second.status === 'conflicts'
    ? { status: 'changed', conflicts: second.conflicts }
    : second;
}
