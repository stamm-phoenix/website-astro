/** The children of the CampFlow member list for the attendance (`anwesenheit.ts`). */
import type { CampflowPerson } from './campflow';
import { CampflowError, campflowGet, getCampflowMembers } from './campflow';
import { dateToLocalParts } from './nikolaus-config';
import { toStufenMember } from './nikolaus-stufen';

const MEMBER_PERSONS = '/lists/member/persons';

/** A child of the CampFlow member list. */
export interface Child {
  id: string;
  firstName: string;
  lastName: string;
  stufen: string[];
}

/** How long the IDs of the children count as current without asking CampFlow again. */
const KNOWN_MS = 60 * 60_000;

/** The children of the last list a Termin showed, only by their IDs, for the day it was read. */
let known: { ids: ReadonlySet<string>; today: string; until: number } | undefined;

/** Forgets the children of the last list (for tests). */
export function resetKnownChildren(): void {
  known = undefined;
}

/** The child of a CampFlow person; `undefined` unless they are a current member of a Stufe. */
function toChild(id: string, person: CampflowPerson, today: string): Child | undefined {
  if (typeof person.join_date === 'string' && person.join_date > today) return undefined;
  const member = toStufenMember(person, today);
  if (!member) return undefined;
  return { id, firstName: member.firstName, lastName: member.lastName, stufen: member.stufen };
}

/** Current members of the CampFlow member list that belong to a Stufe. */
export async function getChildren(now: Date = new Date()): Promise<Child[]> {
  const persons = await getCampflowMembers();
  const today = dateToLocalParts(now).date;
  const children = persons.flatMap((person) => {
    const child = typeof person.id === 'string' ? toChild(person.id, person, today) : undefined;
    return child ? [child] : [];
  });
  known = {
    ids: new Set(children.map((child) => child.id)),
    today,
    until: now.getTime() + KNOWN_MS,
  };
  return children;
}

/**
 * Whether the person is a current child of the member list. A child the page has just shown is
 * known; for anyone else CampFlow is asked for that person, so a new member counts at once.
 */
export async function isCurrentChild(personId: string, now: Date = new Date()): Promise<boolean> {
  const today = dateToLocalParts(now).date;
  if (known?.today === today && now.getTime() < known.until && known.ids.has(personId)) return true;
  try {
    const person = await campflowGet<CampflowPerson>(
      `${MEMBER_PERSONS}/${encodeURIComponent(personId)}`
    );
    return toChild(personId, person, today) !== undefined;
  } catch (error: unknown) {
    if (error instanceof CampflowError && error.status === 404) return false;
    throw error;
  }
}
