import { formatDate, formatName } from './campflowFields';
import { mapGroupToStufe, plainGroupName } from './campflowGroups';
import type { CampflowPerson } from '../../../api/lib/campflow';

/** Whether someone is a member today, will join later or has left. */
export type MitgliedStatus = 'aktiv' | 'kuenftig' | 'ausgetreten';

/** Tab of the member list: everyone, a group (`gruppe:<name>`), no group or the former members. */
export type MitgliederAnsicht = 'alle' | 'ohne-gruppe' | 'ausgetreten' | `gruppe:${string}`;

/** The order of the Stufen; their groups come first, the others follow by name. */
const STUFEN = ['Wölflinge', 'Jungpfadfinder', 'Pfadfinder', 'Rover'];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Status on `today` (`YYYY-MM-DD`) from the join and leave date of the member list. */
export function mitgliedStatus(person: CampflowPerson, today: string): MitgliedStatus {
  const leave = text(person.leave_date);
  if (leave && leave <= today) return 'ausgetreten';
  const join = text(person.join_date);
  return join && join > today ? 'kuenftig' : 'aktiv';
}

/** One line on the membership, e.g. „Mitglied seit 01.09.2019“ or „Ausgetreten am …“. */
export function mitgliedSeit(person: CampflowPerson, today: string): string {
  const status = mitgliedStatus(person, today);
  const join = formatDate(text(person.join_date));
  const leave = formatDate(text(person.leave_date));
  if (status === 'ausgetreten') return leave ? `Ausgetreten am ${leave}` : 'Ausgetreten';
  if (status === 'kuenftig') return `Tritt am ${join} ein`;
  const parts = [join ? `Mitglied seit ${join}` : 'Mitglied'];
  if (leave) parts.push(`tritt am ${leave} aus`);
  return parts.join(', ');
}

/** The CampFlow groups of a person, trimmed and without duplicates. */
export function personGroups(person: CampflowPerson): string[] {
  const groups = Array.isArray(person.group_names) ? person.group_names : [];
  return [...new Set(groups.map(text).filter(Boolean))];
}

function groupRank(group: string): number {
  const stufe = mapGroupToStufe(group);
  return stufe ? STUFEN.indexOf(stufe) : STUFEN.length;
}

/** All groups of the members: the Stufen in their order, then the other groups by name. */
export function gruppen(persons: CampflowPerson[]): string[] {
  const all = new Set(persons.flatMap(personGroups));
  return [...all].sort(
    (a, b) =>
      groupRank(a) - groupRank(b) || plainGroupName(a).localeCompare(plainGroupName(b), 'de')
  );
}

function normalize(value: string): string {
  return value.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Whether every word of the search appears in the name, member number or an e-mail address. */
function matchesSearch(person: CampflowPerson, words: string[]): boolean {
  if (words.length === 0) return true;
  const haystack = normalize(
    [
      formatName(person),
      text(person.membership_number),
      text(person.primary_email),
      ...(Array.isArray(person.cc_emails) ? person.cc_emails.map(text) : []),
    ].join(' ')
  );
  return words.every((word) => haystack.includes(word));
}

function sortName(person: CampflowPerson): string {
  const name = person.name && typeof person.name === 'object' ? person.name : {};
  const { first_name: first, last_name: last } = name as Record<string, unknown>;
  return `${text(last)} ${text(first)}`;
}

/** Search results by tab, in the original person order. */
export function mitgliederNachAnsicht(
  persons: CampflowPerson[],
  search: string,
  today: string
): Map<MitgliederAnsicht, CampflowPerson[]> {
  const words = normalize(search).split(/\s+/).filter(Boolean);
  const results = new Map<MitgliederAnsicht, CampflowPerson[]>();
  function add(view: MitgliederAnsicht, person: CampflowPerson): void {
    const list = results.get(view);
    if (list) list.push(person);
    else results.set(view, [person]);
  }

  for (const person of persons) {
    if (!matchesSearch(person, words)) continue;
    if (mitgliedStatus(person, today) === 'ausgetreten') {
      add('ausgetreten', person);
      continue;
    }
    add('alle', person);
    const groups = personGroups(person);
    if (!groups.length) add('ohne-gruppe', person);
    for (const group of groups) add(`gruppe:${group}`, person);
  }
  return results;
}

/** Persons by last name, then first name. */
export function sortMitglieder(persons: CampflowPerson[]): CampflowPerson[] {
  return persons.toSorted((a, b) => sortName(a).localeCompare(sortName(b), 'de'));
}
