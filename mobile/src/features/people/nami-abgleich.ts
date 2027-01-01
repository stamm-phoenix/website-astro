import type {
  AbgleichFeld,
  AbgleichPaar,
  AbgleichPerson,
  NamiAbgleichData,
} from 'api/lib/nami-abgleich-model';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { dayLabel, details, matches } from './presentation';

const path = '/api/intern/nami-abgleich';
const connections: Record<AbgleichPaar['verbindung'], string> = {
  mitgliedsnummer: 'Über die Mitgliedsnummer gefunden',
  'name-geburtsdatum': 'Über Name und Geburtsdatum gefunden',
  geburtsdatum: 'Über Geburtsdatum und einen Namen gefunden · Bitte Zuordnung prüfen',
  name: 'Über den Namen gefunden · Bitte Zuordnung prüfen',
};

const name = (person: AbgleichPerson): string =>
  [person.vorname, person.nachname].filter(Boolean).join(' ') || 'Ohne Namen';

export function needsReview(pair: AbgleichPaar): boolean {
  return (
    pair.verbindung === 'name' ||
    pair.verbindung === 'geburtsdatum' ||
    pair.felder.some((field) => field.gleich !== true)
  );
}

function comparisonField(field: AbgleichFeld): Row {
  return {
    title: field.label,
    subtitle:
      field.gleich === false
        ? 'Abweichung'
        : field.gleich === null
          ? 'Vergleich unvollständig'
          : 'Übereinstimmend',
    detail: `NaMi · ${field.nami || (field.gleich === null ? 'Nicht geladen' : '–')}\nCampFlow · ${field.campflow || '–'}`,
  };
}

function pairRow(pair: AbgleichPaar): Row {
  const differences = pair.felder.filter((field) => field.gleich !== true);
  return {
    title: name(pair.nami),
    subtitle: needsReview(pair) ? connections[pair.verbindung] : 'Übereinstimmend',
    detail: differences.map((field) => field.label).join(', ') || undefined,
    async open() {
      const fields = differences.length ? differences : pair.felder;
      const rows = fields.map(comparisonField);
      if (differences.length && fields.length < pair.felder.length)
        rows.push({
          title: 'Alle Angaben zeigen',
          async open() {
            return { title: name(pair.nami), rows: pair.felder.map(comparisonField) };
          },
        });
      return { title: name(pair.nami), description: connections[pair.verbindung], rows };
    },
  };
}

function singleRow(person: AbgleichPerson, source: string): Row {
  return {
    title: name(person),
    subtitle: person.gruppen.join(' · ') || undefined,
    detail: person.aktiv ? undefined : 'Ausgetreten',
    async open() {
      return {
        title: name(person),
        description: source,
        rows: details([
          ['Mitgliedsnummer', person.mitgliedsnummer],
          ['Geburtsdatum', person.geburtsdatum && dayLabel(person.geburtsdatum)],
          ['Gruppen', person.gruppen.join(', ')],
          ['Status', person.aktiv ? 'Aktiv' : 'Ausgetreten'],
        ]),
      };
    },
  };
}

function summary(data: NamiAbgleichData, former = false, query = ''): Section {
  const visible = (person: AbgleichPerson): boolean => former || person.aktiv;
  const found = (person: AbgleichPerson): boolean =>
    matches(query, [name(person), person.mitgliedsnummer]);
  const pairs = data.paare.filter(
    (pair) =>
      (visible(pair.nami) || visible(pair.campflow)) && (found(pair.nami) || found(pair.campflow)),
  );
  const namiOnly = 'Nur in NaMi';
  const campflowOnly = 'Nur in CampFlow';
  const views: [string, Row[]][] = [
    ['Mit Unterschieden', pairs.filter(needsReview).map(pairRow)],
    [
      namiOnly,
      data.nurNami
        .filter((person) => visible(person) && found(person))
        .map((person) => singleRow(person, namiOnly)),
    ],
    [
      campflowOnly,
      data.nurCampflow
        .filter((person) => visible(person) && found(person))
        .map((person) => singleRow(person, campflowOnly)),
    ],
    ['Übereinstimmend', pairs.filter((pair) => !needsReview(pair)).map(pairRow)],
  ];
  return {
    title: 'NaMi-Abgleich',
    description: [
      data.namiLoadedAt && `NaMi · ${dayLabel(data.namiLoadedAt)}`,
      data.campflowLoadedAt && `CampFlow · ${dayLabel(data.campflowLoadedAt)}`,
      query && `Suche · ${query}`,
    ]
      .filter(Boolean)
      .join('\n'),
    reload: async () => summary(await request<NamiAbgleichData>(path), former, query),
    rows: views.map(([title, rows]) => ({
      title,
      subtitle: String(rows.length),
      async open() {
        return { title, rows, empty: 'Keine passenden Einträge.' };
      },
    })),
    actions: [
      {
        label: former ? 'Ausgetretene ausblenden' : 'Ausgetretene einbeziehen',
        async run() {
          return summary(data, !former, query);
        },
      },
      {
        label: 'Person suchen',
        fields: [{ key: 'query', label: 'Name oder Mitgliedsnummer', initial: query }],
        async run(values) {
          return summary(data, former, values.query?.trim() ?? '');
        },
      },
      {
        label: 'Neu aus NaMi und CampFlow laden',
        async run() {
          return summary(await request<NamiAbgleichData>(`${path}?refresh=true`), former, query);
        },
      },
    ],
  };
}

export async function namiAbgleich(): Promise<Section> {
  return summary(await request<NamiAbgleichData>(path));
}
