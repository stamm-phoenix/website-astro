import { TAGGED_ROLES, normalizeTag } from './nikolausEinteilung';
import type { EinteilungAssignment, EinteilungPerson, TeamRole } from './nikolausEinteilung';

/**
 * „Nicht zu Familien mit“ of the people on a team's posts that meet the families (not the
 * Fahrer*in), each tag once in its first spelling.
 */
export function teamTags(
  assignments: EinteilungAssignment[],
  persons: ReadonlyMap<string, Pick<EinteilungPerson, 'negativeTags'>>,
  date: string,
  team: string
): string[] {
  const tags = new Map<string, string>();
  for (const assignment of assignments) {
    if (assignment.date !== date || assignment.team !== team) continue;
    if (!TAGGED_ROLES.includes(assignment.role as TeamRole)) continue;
    for (const tag of persons.get(assignment.personId)?.negativeTags ?? []) {
      const key = normalizeTag(tag);
      if (!tags.has(key)) tags.set(key, tag);
    }
  }
  return [...tags.values()];
}

/** Tags that every team of a day with several teams has: families with one of them fit no team. */
export function tagsOfEveryTeam(
  assignments: EinteilungAssignment[],
  persons: ReadonlyMap<string, Pick<EinteilungPerson, 'negativeTags'>>,
  date: string,
  teams: string[]
): string[] {
  if (teams.length < 2) return [];
  const [first, ...others] = teams.map((team) => teamTags(assignments, persons, date, team));
  return first.filter((tag) =>
    others.every((tags) => tags.some((other) => normalizeTag(other) === normalizeTag(tag)))
  );
}
