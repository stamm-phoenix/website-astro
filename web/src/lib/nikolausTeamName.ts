/**
 * How a team of the Nikolausdienst is named on screen and on paper: the letter, and the name the
 * team got for the day if it has one, e.g. „Team A · Rentiere“.
 */
export { TEAM_NAME_MAX } from '../../../api/lib/nikolaus-team-names-model';
export type { TeamNames } from '../../../api/lib/nikolaus-team-names-model';

export function teamTitle(team: string, label?: string | null): string {
  return label ? `Team ${team} · ${label}` : `Team ${team}`;
}

/** The teams with the names of their day after a rename; teams without a name lose theirs. */
export function relabel<T extends { name: string; label?: string }>(
  teams: T[],
  names: Record<string, string>
): T[] {
  return teams.map((team) => ({ ...team, label: names[team.name] }));
}

/**
 * The names of the teams the Steuerung offers on a day. A name of a team removed since stays
 * stored until the season ends, but is shown nowhere, also not on a team only being tried.
 */
export function officialNames(
  names: Record<string, string> | undefined,
  official: readonly string[]
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(names ?? {}).filter(([team]) => official.includes(team))
  );
}
