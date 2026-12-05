/**
 * Posts of the Einteilung whose person took away the tick for them in the list of helpers,
 * e.g. after falling ill. Taking away a tick is always allowed; the Einteilung keeps the team
 * post and warns until somebody else is put there.
 */
import { KITCHEN } from './nikolausEinteilung';
import type { EinteilungAssignment, EinteilungPerson } from './nikolausEinteilung';
import { rolesOn } from './nikolausEinteilungKacheln';

/** A post whose person no longer ticks it. */
export interface AbgemeldeterPosten extends EinteilungAssignment {
  /** Whether the person has no tick left at all on that day. */
  wholeDay: boolean;
}

/** Whether the person still ticks the post on that day; unknown persons do not. */
export function stillTicked(
  person: EinteilungPerson | undefined,
  assignment: Pick<EinteilungAssignment, 'date' | 'role'>
): boolean {
  return rolesOn(person, assignment.date).includes(assignment.role);
}

function withdrawn(
  assignment: EinteilungAssignment,
  persons: Map<string, EinteilungPerson>
): AbgemeldeterPosten {
  return {
    ...assignment,
    wholeDay: rolesOn(persons.get(assignment.personId), assignment.date).length === 0,
  };
}

/** Team posts of the draft whose person no longer ticks them. */
export function abgemeldeteTeamPosten(
  assignments: EinteilungAssignment[],
  persons: Map<string, EinteilungPerson>
): AbgemeldeterPosten[] {
  return assignments
    .filter((a) => a.team !== KITCHEN && persons.has(a.personId))
    .filter((a) => !stillTicked(persons.get(a.personId), a))
    .map((a) => withdrawn(a, persons));
}

/** The team posts that count for a team setting off: without the withdrawn ones. */
export function gueltigePosten(
  assignments: EinteilungAssignment[],
  persons: Map<string, EinteilungPerson>
): EinteilungAssignment[] {
  return assignments.filter((a) => stillTicked(persons.get(a.personId), a));
}

/**
 * Saved kitchen posts on the given days whose person no longer ticks the kitchen. The kitchen
 * follows from the ticks, so they are already gone from the draft; saving makes that the
 * Einteilung.
 */
export function abgemeldeteKuechenPosten(
  rows: EinteilungAssignment[],
  persons: Map<string, EinteilungPerson>,
  dates: string[]
): AbgemeldeterPosten[] {
  return rows
    .filter((row) => row.team === KITCHEN && dates.includes(row.date) && persons.has(row.personId))
    .filter((row) => !stillTicked(persons.get(row.personId), row))
    .map((row) => withdrawn(row, persons));
}
