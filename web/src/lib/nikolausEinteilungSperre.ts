import type { EinteilungAssignment } from './nikolausEinteilung';

/** A post as it is saved: person, day, team, role and pin. */
type Post = Pick<EinteilungAssignment, 'personId' | 'date' | 'team' | 'role' | 'fixed'>;

function key(post: Post): string {
  return JSON.stringify([post.date, post.team, post.role, post.personId, post.fixed]);
}

/**
 * The first locked day whose posts differ between two states of the Einteilung, or `null` when
 * a change leaves every locked day as it is.
 */
export function changedLockedDay(
  before: Post[],
  after: Post[],
  lockedDays: ReadonlySet<string>
): string | null {
  const posts = (list: Post[]) => new Set(list.filter((p) => lockedDays.has(p.date)).map(key));
  const a = posts(before);
  const b = posts(after);
  const changed = [...a, ...b].filter((post) => !a.has(post) || !b.has(post)).sort();
  return changed.length > 0 ? (JSON.parse(changed[0]) as string[])[0] : null;
}

/**
 * The posts to save: the derived ones of the open days and the saved ones of the locked days
 * as they are (kitchen included), so a locked day only counts as changed when it really is.
 */
export function postsToSave(
  derived: Post[],
  saved: Post[],
  lockedDays: ReadonlySet<string>
): Post[] {
  return [
    ...derived.filter((post) => !lockedDays.has(post.date)),
    ...saved.filter((post) => lockedDays.has(post.date)),
  ].map(({ personId, date, team, role, fixed }) => ({ personId, date, team, role, fixed }));
}
