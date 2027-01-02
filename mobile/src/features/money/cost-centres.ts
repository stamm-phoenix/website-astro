import type {
  KategorieStatistik,
  KostenstellenSphaere,
  KostenstellenSummen,
  KostenstelleStatistik,
} from 'api/lib/kostenstellen-model';
import type { KostenstellenUebersicht } from 'api/lib/kostenstellen';
import { gesamt, imJahrGesehen, inAnsicht, jahre, kategorieName, SORTIERUNGEN, sortiere, treffer } from '../../modules/generated/web/src/lib/kostenstellen';
import type { KostenstellenAnsicht, KostenstellenSortierung } from '../../modules/generated/web/src/lib/kostenstellen';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { campflowStand, euro, join } from './format';
import { pdfAction } from '../pdf';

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

function centreRow(centre: KostenstelleStatistik, order: KostenstellenSortierung): Row {
  return {
    title: centre.name,
    subtitle: centre.archived ? 'Archiviert' : undefined,
    detail: euro(centre.balanceCent),
    open: async () => ({
      title: centre.name,
      description: centre.archived ? 'Archiviert' : undefined,
      rows: [...amountRows(centre), ...sortiere(centre.categories, order).map(categoryRow)],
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

function sphereRows(centres: KostenstelleStatistik[], order: KostenstellenSortierung): Row[] {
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
          ...shares.map(({ centre, categories, sums: subtotal }) => centreRow({ ...centre, ...subtotal, categories }, order)),
        ],
      }),
    }];
  });
}

interface CostFilters {
  year: number | null;
  view: KostenstellenAnsicht;
  order: KostenstellenSortierung;
  search: string;
}

const initialFilters: CostFilters = { year: null, view: 'aktuell', order: 'name', search: '' };

function reportSection(data: KostenstellenUebersicht, bySphere: boolean, filters: CostFilters): Section {
  const { year, view, order, search } = filters;
  const title = bySphere ? 'Sphären' : 'Kostenstellen';
  const selected = sortiere(data.costUnits
    .filter((centre) => inAnsicht(centre, view) && (year === null || centre.years.includes(year)) && treffer(centre, search))
    .map((centre) => imJahrGesehen(centre, year)), order);
  const years = jahre(data.costUnits);
  const viewLabel = { aktuell: 'Aktuell', archiviert: 'Archiviert', alle: 'Alle Kostenstellen' }[view];
  const rows = bySphere ? sphereRows(selected, order) : selected.map((centre) => centreRow(centre, order));
  return {
    title,
    description: join(viewLabel, year === null ? 'Alle Jahre' : String(year), campflowStand(data.loadedAt)),
    rows,
    empty: 'Keine Kostenstellen mit Buchungen für diese Auswahl.',
    actions: [
      {
        label: 'Ansicht und Zeitraum wählen',
        fields: [
          { key: 'view', label: 'Ansicht', initial: view, choices: [
            { value: 'aktuell', label: 'Aktuell' }, { value: 'archiviert', label: 'Archiviert' }, { value: 'alle', label: 'Alle Kostenstellen' },
          ] },
          { key: 'year', label: 'Buchungsjahr', initial: year === null ? 'alle' : String(year),
            choices: [{ value: 'alle', label: 'Alle Jahre' }, ...years.map((value) => ({ value: String(value), label: String(value) }))] },
          { key: 'order', label: 'Sortierung', initial: order, choices: [...SORTIERUNGEN] },
          ...(!bySphere ? [{ key: 'search', label: 'Kostenstelle oder Kategorie suchen', initial: search }] : []),
        ],
        run: async (values) => reportSection(data, bySphere, {
          year: years.find((option) => String(option) === values.year) ?? null,
          view: values.view === 'archiviert' || values.view === 'alle' ? values.view : 'aktuell',
          order: SORTIERUNGEN.find(({ value }) => value === values.order)?.value ?? 'name',
          search: values.search?.trim() ?? '',
        }),
      },
      { label: 'Aus CampFlow neu laden', run: () => costReport(bySphere, true, filters) },
      pdfAction(`${title} als PDF`, title, title, [
        join(viewLabel, year === null ? 'Alle Jahre' : String(year), campflowStand(data.loadedAt)), '',
        ...rows.map(({ title, detail }) => join(title, detail)),
      ]),
    ],
  };
}

export async function costReport(bySphere: boolean, refresh = false, filters = initialFilters): Promise<Section> {
  const data = await request<KostenstellenUebersicht>(`${path}${refresh ? '?refresh=true' : ''}`);
  const year = filters.year !== null && jahre(data.costUnits).includes(filters.year) ? filters.year : null;
  return reportSection(data, bySphere, { ...filters, year });
}
