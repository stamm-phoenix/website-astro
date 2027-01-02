import type {
  AbgleichFeld,
  AbgleichPaar,
  AbgleichPerson,
  NamiAbgleichData,
} from 'api/lib/nami-abgleich-model';
import { request } from '../../connection/api';
import {
  nachAbweichung,
  nichtGeladen,
  personName,
  unterschiede,
  unsicher,
  VERBINDUNG_LABEL,
} from '../../modules/generated/web/src/lib/namiAbgleich';
import type { Row, Section } from '../model';
import { dayLabel, details, matches } from './presentation';

const path = '/api/intern/nami-abgleich';

export function needsReview(pair: AbgleichPaar): boolean {
  return unsicher(pair.verbindung) || unterschiede(pair) > 0 || nichtGeladen(pair) > 0;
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
    detail: `NaMi · ${field.gleich === null ? 'Nicht geladen' : field.nami || '–'}\nCampFlow · ${field.campflow || '–'}`,
  };
}

function pairRow(pair: AbgleichPaar): Row {
  const differences = pair.felder.filter((field) => field.gleich !== true);
  const count = unterschiede(pair);
  const name = personName(pair.nami);
  const campflowName = personName(pair.campflow);
  const status = unsicher(pair.verbindung)
    ? 'Bitte prüfen, ob es dieselbe Person ist'
    : count > 0
      ? `${count} ${count === 1 ? 'Unterschied' : 'Unterschiede'}`
      : nichtGeladen(pair) > 0 ? 'Adresse aus NaMi nicht geladen' : 'Stimmt überein';
  return {
    title: name,
    subtitle: status,
    detail: [
      name !== campflowName ? `In CampFlow: ${campflowName}` : '',
      differences.map((field) => field.label).join(', '),
    ].filter(Boolean).join('\n') || undefined,
    async open() {
      const fields = differences.length ? differences : pair.felder;
      const rows = fields.map(comparisonField);
      if (differences.length && fields.length < pair.felder.length)
        rows.push({
          title: 'Alle Angaben zeigen',
          async open() {
            return { title: name, rows: pair.felder.map(comparisonField) };
          },
        });
      return { title: name, description: VERBINDUNG_LABEL[pair.verbindung], rows };
    },
  };
}

function singleRow(person: AbgleichPerson, source: string): Row {
  return {
    title: personName(person),
    subtitle: person.gruppen.join(' · ') || undefined,
    detail: person.aktiv ? undefined : 'Ausgetreten',
    async open() {
      return {
        title: personName(person),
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
    matches(query, [personName(person), person.mitgliedsnummer]);
  const pairs = data.paare.filter(
    (pair) =>
      (visible(pair.nami) || visible(pair.campflow)) && (found(pair.nami) || found(pair.campflow)),
  );
  const namiOnly = 'Nur in NaMi';
  const campflowOnly = 'Nur in CampFlow';
  const review = pairs.filter(needsReview);
  const views: [string, Row[], number?][] = [
    ['Mit Unterschieden', nachAbweichung(review).map(({ label, paare }): Row => ({
      title: label,
      subtitle: String(paare.length),
      async open() {
        return { title: label, rows: paare.map(pairRow) };
      },
    })), review.length],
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
    rows: views.map(([title, rows, count]) => ({
      title,
      subtitle: String(count ?? rows.length),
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
