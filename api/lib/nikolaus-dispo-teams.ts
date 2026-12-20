/**
 * Which teams a stop of the Dispo may go to (`nikolaus-dispo.ts`). Shared with the web frontend
 * like the Dispo itself, so it stays free of Node/browser specific APIs.
 */
import type { DispoProblem } from './nikolaus-dispo';

/** Whether a tag rules out every team of the day for a stop. */
export function blocksEveryTeam(problem: DispoProblem, id: string): boolean {
  const forbidden = problem.forbidden?.[id] ?? [];
  return problem.teams.length > 0 && problem.teams.every((team) => forbidden.includes(team));
}

/**
 * Teams a stop must not go to because of a matching tag. If that is every team, the visit still
 * has to go somewhere: then only the teams with more conflicts than the least one are blocked.
 */
export function blockedTeams(problem: DispoProblem, id: string): string[] {
  const forbidden = problem.forbidden?.[id] ?? [];
  if (!blocksEveryTeam(problem, id)) {
    return problem.teams.filter((team) => forbidden.includes(team));
  }
  const weight = (team: string): number => problem.conflicts?.[id]?.[team] ?? 1;
  const least = Math.min(...problem.teams.map(weight));
  return problem.teams.filter((team) => weight(team) > least);
}

const allowedCache = new WeakMap<DispoProblem, number[][]>();

/**
 * Teams a stop may be assigned to: its fixed team, or any team that is not blocked. A blocked
 * team is never allowed, also when the stop is fixed to it.
 */
export function allowedTeams(problem: DispoProblem, index: number): number[] {
  let allowed = allowedCache.get(problem);
  if (!allowed) {
    allowed = problem.stops.map((stop) => {
      const blocked = blockedTeams(problem, stop.id);
      const fixedTeam = problem.fixed?.[stop.id] ?? '';
      if (problem.teams.includes(fixedTeam) && !blocked.includes(fixedTeam)) {
        return [problem.teams.indexOf(fixedTeam)];
      }
      return problem.teams.flatMap((team, i) => (blocked.includes(team) ? [] : [i]));
    });
    allowedCache.set(problem, allowed);
  }
  return allowed[index];
}
