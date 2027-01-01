import type {
  KategorieStatistik,
  KostenstellenSphaere,
  KostenstellenSummen,
  KostenstelleStatistik,
} from 'api/lib/kostenstellen-model';
import type { KostenstellenUebersicht } from 'api/lib/kostenstellen';
import { gesamt, imJahrGesehen, jahre, kategorieName } from '../../modules/generated/web/src/lib/kostenstellen';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { campflowStand, euro, join } from './format';

const path = '/api/intern/kostenstellen/summen';

const sphereLabels: Record<KostenstellenSphaere | 'ohne', string> = {
  ideal: 'Ideeller Bereich',
  purpose: 'Zweckbetrieb',
  assets: 'Vermögensverwaltung',
  business: 'Wirtschaftlicher Geschäftsbetrieb',
  ohne: 'Ohne Sphäre',
};

function amountRows(sums: KostenstellenSummen): Row[] {
  return [
    { title: 'Einnahmen', detail: euro(sums.incomeCent) },
    { title: 'Ausgaben', detail: euro(sums.expensesCent) },
    { title: 'Saldo', detail: euro(sums.balanceCent) },
    ...(sums.openIncomeCent ? [{ title: 'Offene Einnahmen', detail: euro(sums.openIncomeCent) }] : []),
    ...(sums.openExpensesCent ? [{ title: 'Offene Ausgaben', detail: euro(sums.openExpensesCent) }] : []),
  ];
}

function categoryRow(category: KategorieStatistik): Row {
  return {
    title: kategorieName(category),
    subtitle: sphereLabels[category.sphere ?? 'ohne'],
    detail: euro(category.balanceCent),
    open: async () => ({
      title: kategorieName(category),
      description: sphereLabels[category.sphere ?? 'ohne'],
      rows: amountRows(category),
    }),
  };
}

function centreRow(centre: KostenstelleStatistik): Row {
  return {
    title: centre.name,
    subtitle: centre.archived ? 'Archiviert' : undefined,
    detail: euro(centre.balanceCent),
    open: async () => ({
      title: centre.name,
      description: centre.archived ? 'Archiviert' : undefined,
      rows: [...amountRows(centre), ...centre.categories.map(categoryRow)],
    }),
  };
}

interface SphereShare {
  centre: KostenstelleStatistik;
  categories: KategorieStatistik[];
  sums: KostenstellenSummen;
}

export function sphereShares(
  centres: KostenstelleStatistik[],
  sphere: KostenstellenSphaere | 'ohne'
): SphereShare[] {
  return centres.flatMap((centre) => {
    const categories = centre.categories.filter((category) =>
      (category.sphere ?? 'ohne') === sphere &&
      Boolean(category.bookings || category.incomeCent || category.expensesCent ||
        category.openIncomeCent || category.openExpensesCent)
    );
    return categories.length ? [{ centre, categories, sums: gesamt(categories) }] : [];
  });
}

function sphereRows(centres: KostenstelleStatistik[]): Row[] {
  const spheres = Object.keys(sphereLabels) as (KostenstellenSphaere | 'ohne')[];
  return spheres.flatMap((sphere) => {
    const shares = sphereShares(centres, sphere);
    if (sphere === 'ohne' && shares.length === 0) return [];
    const sums = gesamt(shares.map((share) => share.sums));
    return [{
      title: sphereLabels[sphere],
      detail: euro(sums.balanceCent),
      open: async () => ({
        title: sphereLabels[sphere],
        rows: [
          ...amountRows(sums),
          ...shares.map(({ centre, categories, sums: subtotal }) => centreRow({ ...centre, ...subtotal, categories })),
        ],
      }),
    }];
  });
}

function reportSection(data: KostenstellenUebersicht, bySphere: boolean, year: number | null): Section {
  const title = bySphere ? 'Sphären' : 'Kostenstellen';
  const selected = data.costUnits
    .filter((centre) => year === null || centre.years.includes(year))
    .map((centre) => imJahrGesehen(centre, year))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, 'de'));
  const years = jahre(data.costUnits);
  return {
    title,
    description: join(year === null ? 'Alle Jahre' : String(year), campflowStand(data.loadedAt)),
    rows: bySphere ? sphereRows(selected) : selected.map(centreRow),
    empty: 'Keine Kostenstellen mit Buchungen in diesem Zeitraum.',
    actions: [
      ...(years.length ? [{
        label: 'Zeitraum wählen',
        fields: [{
          key: 'year',
          label: 'Buchungsjahr',
          initial: year === null ? 'alle' : String(year),
          choices: [{ value: 'alle', label: 'Alle Jahre' }, ...years.map((value) => ({ value: String(value), label: String(value) }))],
        }],
        run: async ({ year: value }: Record<string, string>) => reportSection(data, bySphere, years.find((option) => String(option) === value) ?? null),
      }] : []),
      { label: 'Aus CampFlow neu laden', run: () => costReport(bySphere, true, year) },
    ],
  };
}

export async function costReport(bySphere: boolean, refresh = false, year: number | null = null): Promise<Section> {
  const data = await request<KostenstellenUebersicht>(`${path}${refresh ? '?refresh=true' : ''}`);
  return reportSection(data, bySphere, year);
}
