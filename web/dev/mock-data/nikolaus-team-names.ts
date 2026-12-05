/** Names of the teams per day in the demo: date → team letter → name. */
export const teamNames = new Map<string, Record<string, string>>();

/** The teams of a day with their names. */
export function labelled<T extends { name: string }>(
  date: string,
  teams: T[]
): (T & { label?: string })[] {
  const names = teamNames.get(date) ?? {};
  return teams.map((team) => (names[team.name] ? { ...team, label: names[team.name] } : team));
}
