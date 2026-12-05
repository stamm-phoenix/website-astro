import type { Transaction } from 'kysely';
import type { Database } from './db-schema';
import { getDb } from './db';
import type { Db } from './db';
import { deleteNikolausState, mutateNikolausState, readNikolausState } from './nikolaus-state';

/**
 * Optional names of the teams per visit day (e.g. Team A „Rentiere“), shown next to the letter
 * in the Leitendenbereich. Only for the staff: they are never baked into the public pages,
 * because a name may name people. Stored as one document in `nikolaus.state`.
 */

/** Team names per day: date → team letter → name. */
export type TeamNames = Record<string, Record<string, string>>;

const KEY = 'team-names';

/** Longest name; it has to fit next to the letter on a phone. */
export const TEAM_NAME_MAX = 30;

function parse(value: unknown): TeamNames {
  if (typeof value !== 'object' || value === null) return {};
  const names: TeamNames = {};
  for (const [date, teams] of Object.entries(value as Record<string, unknown>)) {
    if (typeof teams !== 'object' || teams === null) continue;
    for (const [team, name] of Object.entries(teams as Record<string, unknown>)) {
      if (typeof name === 'string' && name.trim()) (names[date] ??= {})[team] = name.trim();
    }
  }
  return names;
}

export async function getTeamNames(db: Db = getDb()): Promise<TeamNames> {
  return parse((await readNikolausState(KEY, db))?.data);
}

/** Names a team of a day; an empty name removes it. Answers with the names of that day. */
export async function setTeamName(
  date: string,
  team: string,
  name: string
): Promise<Record<string, string>> {
  const trimmed = name.trim().slice(0, TEAM_NAME_MAX);
  const next = await mutateNikolausState(KEY, parse, (current) => {
    const day = { ...(current[date] ?? {}) };
    if (trimmed) day[team] = trimmed;
    else delete day[team];
    const all = { ...current, [date]: day };
    if (Object.keys(day).length === 0) delete all[date];
    return all;
  });
  return next?.[date] ?? {};
}

/** The teams of a day with their names, for the pages that show them. */
export function withTeamNames<T extends { name: string }>(
  teams: T[],
  names: Record<string, string> | undefined
): (T & { label?: string })[] {
  return teams.map((team) => (names?.[team.name] ? { ...team, label: names[team.name] } : team));
}

/** Removes all names, with the bookings after the season. */
export async function deleteTeamNames(trx: Transaction<Database>): Promise<number> {
  const existed = (await readNikolausState(KEY, trx)) !== undefined;
  await deleteNikolausState(KEY, trx);
  return existed ? 1 : 0;
}
