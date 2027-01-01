import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { berlinToday, dayLabel, details, matches, text } from './presentation';

interface MitgliederData {
  loadedAt: string;
  columns: CampflowColumn[];
  persons: CampflowPerson[];
}

const path = '/api/intern/mitglieder';

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function names(person: CampflowPerson): { first: string; last: string } {
  const name = record(person.name);
  return { first: text(name.first_name), last: text(name.last_name) };
}

export function memberName(person: CampflowPerson): string {
  const { first, last } = names(person);
  return [first, last].filter(Boolean).join(' ') || text(person.name) || 'Ohne Namen';
}

export function memberGroups(person: CampflowPerson): string[] {
  return Array.isArray(person.group_names)
    ? [...new Set(person.group_names.map(text).filter(Boolean))]
    : [];
}

export function membershipStatus(
  person: CampflowPerson,
  today: string,
): 'current' | 'future' | 'former' {
  const leave = text(person.leave_date);
  if (leave && leave <= today) return 'former';
  return text(person.join_date) > today ? 'future' : 'current';
}

function membershipLabel(person: CampflowPerson, today: string): string {
  const status = membershipStatus(person, today);
  if (status === 'former') return `Ausgetreten am ${dayLabel(text(person.leave_date))}`;
  if (status === 'future') return `Tritt am ${dayLabel(text(person.join_date))} ein`;
  return text(person.join_date) ? `Mitglied seit ${dayLabel(text(person.join_date))}` : 'Mitglied';
}

function formatValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Ja' : 'Nein';
  if (Array.isArray(value)) return value.map(formatValue).filter(Boolean).join(', ');
  const scalar = text(value);
  return scalar ? dayLabel(scalar) : '';
}

function addressValue(value: unknown): string {
  const address = record(value);
  return [
    text(address.postal_info),
    text(address.street),
    text(address.address_addition),
    [
      text(address.postcode ?? address.zip ?? address.postal_code ?? address.zip_code),
      text(address.city),
    ]
      .filter(Boolean)
      .join(' '),
  ]
    .filter(Boolean)
    .join(', ');
}

function phoneValue(value: unknown): string {
  if (!Array.isArray(value)) return text(value);
  return value
    .map((phone: unknown) => text(phone) || text(record(phone).number))
    .filter(Boolean)
    .join(', ');
}

function memberDetail(person: CampflowPerson, columns: CampflowColumn[], today: string): Section {
  return {
    title: memberName(person),
    description: membershipLabel(person, today),
    rows: details([
      ['Gruppen', memberGroups(person).join(', ')],
      ['Mitgliedsnummer', text(person.membership_number)],
      ['Geburtsdatum', dayLabel(text(person.birthdate))],
      ['Alter', text(person.age)],
      ['Eintritt', dayLabel(text(person.join_date))],
      ['Austritt', dayLabel(text(person.leave_date))],
      ['E-Mail', text(person.primary_email) || text(person.email)],
      ['Weitere E-Mail-Adressen', formatValue(person.cc_emails)],
      ['Telefon', phoneValue(person.phone_numbers)],
      ['Adresse', addressValue(person.address)],
      ...columns
        .filter((column) => /^col_[a-zA-Z0-9_]+$/.test(column.id) && Boolean(column.name.trim()))
        .map((column): [string, string] => [column.name, formatValue(person[column.id])]),
    ]),
  };
}

function memberList(
  title: string,
  data: MitgliederData,
  persons: CampflowPerson[],
  today: string,
): Section {
  const rows: Row[] = [...persons]
    .sort((a, b) => {
      const left = names(a);
      const right = names(b);
      return (
        (left.last || memberName(a)).localeCompare(right.last || memberName(b), 'de') ||
        left.first.localeCompare(right.first, 'de')
      );
    })
    .map((person) => ({
      title: memberName(person),
      subtitle: memberGroups(person).join(' · ') || 'Ohne Gruppe',
      detail: membershipLabel(person, today),
      async open() {
        return memberDetail(person, data.columns, today);
      },
    }));
  return { title, rows, empty: 'Keine passenden Mitglieder gefunden.' };
}

export function membersView(data: MitgliederData, today: string): Section {
  const active = data.persons.filter((person) => membershipStatus(person, today) !== 'former');
  const former = data.persons.filter((person) => membershipStatus(person, today) === 'former');
  const groups = [...new Set(active.flatMap(memberGroups))].sort((a, b) =>
    a.localeCompare(b, 'de'),
  );
  const groupRow = (title: string, persons: CampflowPerson[]): Row => ({
    title,
    subtitle: String(persons.length),
    async open() {
      return memberList(title, data, persons, today);
    },
  });
  return {
    title: 'Mitglieder',
    description: data.loadedAt ? `Stand ${dayLabel(data.loadedAt)}` : undefined,
    reload: mitglieder,
    rows: [
      groupRow('Alle Mitglieder', active),
      ...groups.map((group) =>
        groupRow(
          group,
          active.filter((person) => memberGroups(person).includes(group)),
        ),
      ),
      groupRow(
        'Ohne Gruppe',
        active.filter((person) => memberGroups(person).length === 0),
      ),
      groupRow('Ausgetreten', former),
    ],
    actions: [
      {
        label: 'Mitglied suchen',
        fields: [{ key: 'query', label: 'Name, Mitgliedsnummer oder E-Mail', required: true }],
        async run({ query }) {
          if (!query?.trim()) throw new Error('Gib einen Suchbegriff ein.');
          const found = data.persons.filter((person) =>
            matches(query, [
              memberName(person),
              text(person.membership_number),
              text(person.primary_email),
              formatValue(person.cc_emails),
            ]),
          );
          return memberList('Suchergebnisse', data, found, today);
        },
      },
      {
        label: 'Neu aus CampFlow laden',
        async run() {
          return membersView(await request<MitgliederData>(`${path}?refresh=true`), berlinToday());
        },
      },
    ],
  };
}

export async function mitglieder(): Promise<Section> {
  return membersView(await request<MitgliederData>(path), berlinToday());
}

export async function activeChildrenInOtherGroups(
  currentStage: string,
  today: string,
  existingIds: ReadonlySet<string>,
  query: string,
): Promise<{ id: string; name: string; stages: string[] }[]> {
  const { persons } = await request<MitgliederData>(path);
  return persons
    .flatMap((person) => {
      if (existingIds.has(person.id) || membershipStatus(person, today) !== 'current') return [];
      const stages = memberStages(memberGroups(person));
      const name = memberName(person);
      if (!stages.length || stages.includes(currentStage) || !matches(query, [name, ...stages]))
        return [];
      return [{ id: person.id, name, stages }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** CampFlow groups can carry an emoji or one of the stage's common shortened names. */
export function memberStages(groups: string[]): string[] {
  const stagePrefixes: [RegExp, string][] = [
    [/^(wölfling|wös)/, 'Wölflinge'],
    [/^(jungpfadfinder|jupfi)/, 'Jungpfadfinder'],
    [/^(pfadfinder|pfadi)/, 'Pfadfinder'],
    [/^rover/, 'Rover'],
  ];
  return [
    ...new Set(
      groups.flatMap((group) => {
        const key = group
          .replace(/[^\p{L}\s]/gu, '')
          .trim()
          .toLowerCase();
        const stage = stagePrefixes.find(([prefix]) => prefix.test(key));
        return stage ? [stage[1]] : [];
      }),
    ),
  ];
}
