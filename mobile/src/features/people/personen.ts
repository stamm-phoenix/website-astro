import type {
  CampflowMitglied,
  LeitendenKonto,
  Person,
  PersonenUebersicht,
  PersonInput,
} from 'api/lib/personen-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { dayLabel, details, matches } from './presentation';

const path = '/api/intern/pflege/personen';
const groups: Record<Person['gruppe'], string> = {
  leitende: 'Leitende',
  altleitende: 'Altleitende',
  weitere: 'Weitere Personen',
};

interface PersonContext {
  data: PersonenUebersicht;
  konto?: LeitendenKonto;
  person?: Person;
}

const load = (): Promise<PersonenUebersicht> => request(path);
const memberName = (member: CampflowMitglied): string =>
  `${member.firstName} ${member.lastName}`.trim() || 'Ohne Namen';

function save(context: PersonContext, input: PersonInput): Promise<unknown> {
  const { person } = context;
  return request(person ? `${path}/${person.id}` : path, {
    method: person ? 'PATCH' : 'POST',
    body: { ...input, etag: person?.etag },
  });
}

function linkInput(context: PersonContext, campflowPersonId: string): PersonInput {
  const { person, konto } = context;
  return {
    name: konto?.name ?? person?.name ?? '',
    login: konto?.login ?? person?.login ?? '',
    gruppe: konto ? 'leitende' : (person?.gruppe ?? 'weitere'),
    aktiv: konto ? true : (person?.aktiv ?? true),
    campflowPersonId,
  };
}

function memberCandidates(context: PersonContext, query: string): Section {
  const { data, person, konto } = context;
  const occupied = new Set(
    data.personen.filter((item) => item.id !== person?.id).map((item) => item.campflowPersonId),
  );
  const candidates = (!konto && !person ? [] : (data.campflow ?? []))
    .filter(
      (member) =>
        !occupied.has(member.id) &&
        member.id !== person?.campflowPersonId &&
        matches(query, [memberName(member), ...member.groups]),
    )
    .sort(
      (a, b) =>
        Number(a.ausgetreten) - Number(b.ausgetreten) ||
        memberName(a).localeCompare(memberName(b), 'de'),
    );
  return {
    title: 'CampFlow-Mitglied auswählen',
    async reload() {
      return memberCandidates(findContext(await load(), konto?.login, person?.id), query);
    },
    empty: 'Keine verfügbaren Mitglieder passen zur Suche.',
    rows: candidates.map((member): Row => ({
      title: memberName(member),
      subtitle: member.ausgetreten ? 'Ausgetreten' : member.groups.join(' · '),
      actions: [
        {
          label: 'Verknüpfen',
          confirm: `${konto?.name ?? person?.name} mit ${memberName(member)} in CampFlow verknüpfen?`,
          async run() {
            await save(context, linkInput(context, member.id));
            return `Mit ${memberName(member)} verknüpft.`;
          },
        },
      ],
    })),
  };
}

function editOther(data: PersonenUebersicht, person?: Person): Action {
  const groupOptions = [
    { value: 'altleitende', label: groups.altleitende },
    { value: 'weitere', label: groups.weitere },
  ];
  return {
    label: person ? 'Person bearbeiten' : 'Person hinzufügen',
    fields: [
      { key: 'name', label: 'Name', initial: person?.name, required: true },
      { key: 'login', label: 'Microsoft-Konto (E-Mail)', initial: person?.login },
      {
        key: 'gruppe',
        label: 'Gruppe',
        choices: groupOptions,
        initial: person?.gruppe === 'altleitende' ? 'altleitende' : 'weitere',
        required: true,
      },
      {
        key: 'aktiv',
        label: 'Im Protokoll zur Auswahl anbieten',
        initial: person?.aktiv === false ? 'nein' : 'ja',
        required: true,
        choices: [
          { label: 'Ja', value: 'ja' },
          { label: 'Nein', value: 'nein' },
        ],
      },
    ],
    async run(values) {
      const gruppe = values.gruppe;
      if (gruppe !== 'altleitende' && gruppe !== 'weitere')
        throw new Error('Wähle die Gruppe aus.');
      const login = values.login?.trim().toLowerCase() ?? '';
      if (login && data.leitende?.some((konto) => konto.login.toLowerCase() === login)) {
        throw new Error(
          'Dieses Konto gehört zur Gruppe der Leitenden. Öffne es in der Liste der Leitenden.',
        );
      }
      await save(
        { data, person },
        {
          name: values.name?.trim() ?? '',
          login,
          gruppe,
          aktiv: values.aktiv === 'ja',
          campflowPersonId: person?.campflowPersonId ?? '',
        },
      );
      return person ? 'Person gespeichert.' : 'Person hinzugefügt.';
    },
  };
}

function personDetail(context: PersonContext): Section {
  const { data, konto, person } = context;
  if (!konto && !person) return { rows: [], empty: 'Die Person ist nicht mehr verfügbar.' };
  const linked = data.campflow?.find((member) => member.id === person?.campflowPersonId);
  const title = konto?.name ?? person?.name ?? 'Person';
  const actions: Action[] = [];
  if (data.campflow && (konto || (person && person.gruppe !== 'leitende'))) {
    actions.push({
      label: person?.campflowPersonId ? 'CampFlow-Verknüpfung ändern' : 'Mit CampFlow verknüpfen',
      fields: [{ key: 'query', label: 'Name oder Gruppe', required: true }],
      async run({ query }) {
        if (!query?.trim()) throw new Error('Gib einen Namen oder eine Gruppe ein.');
        return memberCandidates(context, query);
      },
    });
  }
  if (person?.campflowPersonId && (konto || person.gruppe !== 'leitende')) {
    actions.push({
      label: 'Verknüpfung lösen',
      confirm: `Die CampFlow-Verknüpfung für ${title} lösen?`,
      async run() {
        await save(context, linkInput(context, ''));
        return 'Verknüpfung gelöst.';
      },
    });
  }
  if (person && !konto && person.gruppe !== 'leitende') actions.unshift(editOther(data, person));
  if (person && !konto && data.leitende && person.gruppe === 'leitende') {
    actions.push({
      label: 'Zu den Altleitenden verschieben',
      confirm: `${title} zu den Altleitenden verschieben?`,
      async run() {
        await save(context, {
          ...linkInput(context, person.campflowPersonId),
          gruppe: 'altleitende',
          aktiv: true,
        });
        return 'Zu den Altleitenden verschoben.';
      },
    });
  }
  if (
    person &&
    (!konto ? person.gruppe !== 'leitende' || data.leitende !== null : !person.campflowPersonId)
  ) {
    actions.push({
      label: konto ? 'Verknüpfungseintrag löschen' : 'Person löschen',
      confirm: `Den Eintrag für ${title} endgültig löschen?`,
      async run() {
        await request(`${path}/${person.id}`, { method: 'DELETE', etag: person.etag });
        return 'Eintrag gelöscht.';
      },
    });
  }
  return {
    title,
    actions,
    rows: details([
      ['Gruppe', konto ? groups.leitende : person && groups[person.gruppe]],
      ['Microsoft-Konto', konto?.login ?? person?.login],
      [
        'CampFlow',
        linked
          ? memberName(linked)
          : person?.campflowPersonId
            ? 'Verknüpft · Name nicht verfügbar'
            : 'Nicht verknüpft',
      ],
      [
        'Im Protokoll zur Auswahl',
        konto || person?.gruppe === 'leitende' ? undefined : person?.aktiv ? 'Ja' : 'Nein',
      ],
      ['Zuletzt geändert', person && dayLabel(person.updatedAt)],
    ]),
  };
}

function findContext(data: PersonenUebersicht, login?: string, id?: number): PersonContext {
  const person = data.personen.find((item) => (login ? item.login === login : item.id === id));
  const konto = data.leitende?.find((item) => item.login === (login ?? person?.login));
  return { data, person, konto };
}

function groupSection(data: PersonenUebersicht, gruppe: Person['gruppe']): Section {
  const activeLogins = new Set((data.leitende ?? []).map((konto) => konto.login));
  const rows: Row[] = [];
  if (gruppe === 'leitende') {
    rows.push(
      ...(data.leitende ?? []).map((konto): Row => ({
        title: konto.name,
        subtitle: findContext(data, konto.login).person?.campflowPersonId
          ? 'Mit CampFlow verknüpft'
          : 'Nicht verknüpft',
        async open() {
          return personDetail(findContext(await load(), konto.login));
        },
      })),
    );
  }
  for (const person of data.personen.filter(
    (entry) => entry.gruppe === gruppe && !activeLogins.has(entry.login),
  )) {
    rows.push({
      title: person.name,
      subtitle:
        gruppe === 'leitende'
          ? data.leitende
            ? 'Nicht mehr in der Gruppe der Leitenden'
            : 'Microsoft-Gruppe nicht verfügbar'
          : person.aktiv
            ? 'Aktiv'
            : 'Inaktiv',
      async open() {
        return personDetail(findContext(await load(), undefined, person.id));
      },
    });
  }
  return { title: groups[gruppe], rows, empty: 'Keine Personen in dieser Gruppe.' };
}

export async function personen(): Promise<Section> {
  const data = await load();
  const unavailable = [
    !data.leitende && 'Microsoft-Konten',
    !data.campflow && 'CampFlow-Mitglieder',
  ].filter(Boolean);
  return {
    description: unavailable.length
      ? `Zurzeit nicht verfügbar: ${unavailable.join(', ')}.`
      : undefined,
    actions: [editOther(data)],
    rows: (Object.keys(groups) as Person['gruppe'][]).map((gruppe) => ({
      title: groups[gruppe],
      async open() {
        return groupSection(await load(), gruppe);
      },
    })),
  };
}
