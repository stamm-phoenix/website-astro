/**
 * How a team of the Nikolausdienst is named on screen and on paper: the letter, and the name the
 * team got for the day if it has one, e.g. „Team A · Rentiere“.
 */
export function teamTitle(team: string, label?: string | null): string {
  return label ? `Team ${team} · ${label}` : `Team ${team}`;
}

/** Longest name of a team; the API refuses longer ones. */
export const TEAM_NAME_MAX = 30;
