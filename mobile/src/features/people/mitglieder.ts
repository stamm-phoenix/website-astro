import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import type { Ich } from 'api/lib/personen-model';
import { request } from '../../connection/api';
import {
  groupDisplayName,
  mapGroupToStufe,
  plainGroupName,
} from '../../modules/generated/web/src/lib/campflowGroups';
import { ageAt, formatValue, getPersonFields } from '../../modules/generated/web/src/lib/campflowFields';
import type { Action, Row, Section } from '../model';
import { pdfAction } from '../pdf';
import { berlinToday, dayLabel, matches, stufen, text } from './presentation';

interface MitgliederData {
  loadedAt: string;
  columns: CampflowColumn[];
  persons: CampflowPerson[];
}

const path = '/api/intern/mitglieder';
const hiddenFields = new Set([
  'name', 'age', 'join_date', 'leave_date', 'id', 'external_id', 'creation_date',
  'bank_account', 'sepa_mandate', 'health', 'intolerances', 'diet', 'notes',
]);
const euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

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
  const join = text(person.join_date);
  const leave = text(person.leave_date);
  return [
    join ? `Mitglied seit ${dayLabel(join)}` : 'Mitglied',
    leave ? `tritt am ${dayLabel(leave)} aus` : '',
  ].filter(Boolean).join(', ');
}

function memberDetail(person: CampflowPerson, columns: CampflowColumn[], today: string, ownId?: string): Section {
  const age = ageAt(person, today);
  const rows = getPersonFields(person, columns)
    .filter(({ key, label, text }) => key !== label && !hiddenFields.has(key) && text)
    .map(({ key, label, text }): Row => ({
      title: label,
      detail: key === 'custom_annuity_amount' && typeof person.custom_annuity_amount === 'number'
        ? euros.format(person.custom_annuity_amount / 100)
        : text,
    }));
  return {
    title: `${memberName(person)}${person.id === ownId ? ' (ich)' : ''}`,
    description: [membershipLabel(person, today), age === null ? '' : `${age} Jahre`].filter(Boolean).join(' · '),
    rows,
  };
}

type View = 'all' | 'former' | 'ungrouped' | `group:${string}`;

function visibleMembers(data: MitgliederData, today: string, view: View, query: string): CampflowPerson[] {
  return data.persons.filter((person) => {
    const former = membershipStatus(person, today) === 'former';
    const groups = memberGroups(person);
    if (view === 'former' ? !former : former) return false;
    if (view === 'ungrouped' && groups.length !== 0) return false;
    if (view.startsWith('group:') && !groups.includes(view.slice(6))) return false;
    return matches(query, [
      memberName(person),
      text(person.membership_number),
      text(person.primary_email),
      formatValue(person.cc_emails),
    ]);
  });
}

function memberList(
  title: string,
  data: MitgliederData,
  view: View,
  today: string,
  query = '',
  ownId?: string,
): Section {
  const persons = visibleMembers(data, today, view, query).sort((a, b) => {
      const left = names(a);
      const right = names(b);
      return (
        (left.last || memberName(a)).localeCompare(right.last || memberName(b), 'de') ||
        left.first.localeCompare(right.first, 'de')
      );
    });
  const rows: Row[] = persons.map((person) => ({
      title: `${memberName(person)}${person.id === ownId ? ' (ich)' : ''}`,
      subtitle: memberGroups(person).map(groupDisplayName).join(' · ') || 'Ohne Gruppe',
      detail: membershipLabel(person, today),
      async open() {
        return memberDetail(person, data.columns, today, ownId);
      },
    }));
  return {
    title,
    rows,
    actions: [
      search(data, view, today, query, ownId),
      ...(persons.length ? [membersPdf(title, data, persons, today, query)] : []),
    ],
    async reload() {
      return memberList(title, await request<MitgliederData>(path), view, berlinToday(), query, ownId);
    },
    empty: 'Keine passenden Mitglieder gefunden.',
  };
}

function membersPdf(
  title: string,
  data: MitgliederData,
  persons: CampflowPerson[],
  today: string,
  query: string,
): Action {
  const exportFields = new Set(['Geburtsdatum', 'Gruppen', 'Telefon', 'E-Mail', 'Weitere E-Mails', 'Adresse']);
  return pdfAction('Mitgliederliste als PDF', title, `${title} ${today}`, [
    `Stand ${dayLabel(today)} · ${persons.length} Mitglieder`,
    ...(query ? [`Suche: ${query}`] : []),
    '',
    ...persons.flatMap((person) => {
      const age = ageAt(person, today);
      const fields = memberDetail(person, data.columns, today).rows.filter(({ title }) =>
        exportFields.has(title) || /eltern|erziehungsberechtig|notfall/i.test(title),
      );
      return [
        [memberName(person), age === null ? '' : `${age} Jahre`, membershipLabel(person, today)].filter(Boolean).join(' · '),
        ...fields.map(({ title, detail }) => `${title}: ${detail}`),
        '',
      ];
    }),
  ]);
}

function search(data: MitgliederData, view: View, today: string, query: string, ownId?: string): Action {
  return {
    label: 'Mitglied suchen',
    fields: [{ key: 'query', label: 'Name, Mitgliedsnummer oder E-Mail', initial: query }],
    async run({ query }) {
      return memberList(query?.trim() ? 'Suchergebnisse' : 'Mitglieder', data, view, today, query?.trim(), ownId);
    },
  };
}

export function membersView(data: MitgliederData, today: string, ownId?: string): Section {
  const groups = [...new Set(data.persons.flatMap(memberGroups))];
  const stageOrder: string[] = Object.values(stufen);
  const rank = (group: string): number => {
    const stage = mapGroupToStufe(group);
    return stage ? stageOrder.indexOf(stage) : stageOrder.length;
  };
  groups.sort((a, b) =>
    rank(a) - rank(b) || plainGroupName(a).localeCompare(plainGroupName(b), 'de'),
  );
  const groupRow = (title: string, view: View): Row => ({
    title,
    subtitle: String(visibleMembers(data, today, view, '').length),
    async open() {
      return memberList(title, data, view, today, '', ownId);
    },
  });
  return {
    title: 'Mitglieder',
    description: data.loadedAt ? `Stand ${dayLabel(data.loadedAt)}` : undefined,
    reload: mitglieder,
    rows: [
      groupRow('Alle Mitglieder', 'all'),
      ...groups.map((group) => groupRow(groupDisplayName(group), `group:${group}`)),
      groupRow('Ohne Gruppe', 'ungrouped'),
      groupRow('Ausgetreten', 'former'),
    ],
    actions: [
      search(data, 'all', today, '', ownId),
      {
        label: 'Neu aus CampFlow laden',
        async run() {
          return membersView(await request<MitgliederData>(`${path}?refresh=true`), berlinToday(), ownId);
        },
      },
    ],
  };
}

export async function mitglieder(): Promise<Section> {
  const [data, ich] = await Promise.all([
    request<MitgliederData>(path),
    request<Ich>('/api/intern/ich').catch(() => undefined),
  ]);
  return membersView(data, berlinToday(), ich?.campflow?.id);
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
  return [...new Set(groups.flatMap((group) => {
    const stage = mapGroupToStufe(group);
    return stage ? [stage] : [];
  }))];
}
