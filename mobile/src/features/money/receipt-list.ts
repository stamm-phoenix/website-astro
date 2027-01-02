import type { CampflowBeleg } from 'api/lib/campflow-belege-model';
import type { CampflowBelege } from 'api/lib/campflow-belege';
import type { StaffBeleg } from 'api/lib/beleg-model';
import type { Action, Row, Section } from '../model';
import { campflowStand, join } from './format';
import { pdfAction } from '../pdf';
import { receiptsPath } from './receipt-files';

interface Entry {
  row: Row;
  day: string;
  source: 'website' | 'campflow';
  status: string;
  mine: boolean;
  units: string[];
  categories: string[];
  search: string;
  image?: string;
}

interface ReceiptFilter {
  search?: string;
  source?: string;
  status?: string;
  unit?: string;
  category?: string;
  mine?: string;
  view?: string;
}

export function shownReceipts(entries: Entry[], filters: ReceiptFilter): Entry[] {
  const words = filters.search?.toLocaleLowerCase('de').trim().split(/\s+/).filter(Boolean) ?? [];
  return entries.filter((entry) =>
    (!filters.source || entry.source === filters.source) &&
    (!filters.status || entry.status === filters.status) &&
    (!filters.unit || entry.units.includes(filters.unit)) &&
    (!filters.category || entry.categories.includes(filters.category)) &&
    (filters.mine !== 'yes' || entry.mine) &&
    words.every((word) => entry.search.toLocaleLowerCase('de').includes(word)));
}

export function receiptList(
  local: StaffBeleg[],
  campflow: CampflowBelege | null,
  localRow: (receipt: StaffBeleg) => Row,
  campflowRow: (receipt: CampflowBeleg) => Row,
  actions: Action[],
  filters: ReceiptFilter = {}
): Section {
  const transferred = new Set(local.flatMap((receipt) => receipt.campflow?.number ? [receipt.campflow.number] : []));
  const entries: Entry[] = [
    ...local.map((receipt): Entry => ({
      row: localRow(receipt), day: receipt.date, source: 'website', status: receipt.status,
      mine: receipt.mine === true, units: [receipt.kostenstelle || receipt.aktion], categories: [receipt.kategorie],
      search: join(receipt.shop, receipt.paidBy, receipt.kostenstelle, receipt.kategorie, receipt.aktion, receipt.submittedByName),
      image: receipt.hasImage ? `${receiptsPath}/${encodeURIComponent(receipt.id)}/foto?thumb=1` : undefined,
    })),
    ...(campflow?.belege ?? [])
      .filter(({ number }) => !number || !transferred.has(number))
      .map((receipt): Entry => ({
        row: campflowRow(receipt), source: 'campflow', day: receipt.date ?? receipt.uploadedAt ?? '',
        status: { unbooked: 'Noch nicht gebucht', open: 'Gebucht', settled: 'Bezahlt' }[receipt.status],
        mine: receipt.mine, units: receipt.costUnits.map(({ name }) => name), categories: receipt.categories.map(({ name }) => name),
        search: join(receipt.number, receipt.description, receipt.fileName, receipt.paidBy,
          ...receipt.costUnits.map(({ name }) => name), ...receipt.categories.map(({ name }) => name)),
        image: `/api/intern/abrechnung/belege/${encodeURIComponent(receipt.number ?? receipt.id)}/vorschau`,
      })),
  ];
  const priority: Record<string, number> = { Eingereicht: 0, Angenommen: 1, 'Noch nicht gebucht': 2 };
  const visible = shownReceipts(entries, filters).sort((a, b) =>
    (priority[a.status] ?? 3) - (priority[b.status] ?? 3) || b.day.localeCompare(a.day));
  const choices = (values: string[], all: string): { value: string; label: string }[] => [
    { value: '', label: all },
    ...[...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')).map((value) => ({ value, label: value })),
  ];
  const gallery = filters.view === 'gallery';
  return {
    title: gallery ? 'Beleggalerie' : undefined,
    description: join(campflowStand(campflow?.loadedAt ?? null),
      campflow ? undefined : 'Belege aus CampFlow konnten nicht geladen werden.'),
    rows: visible.map((entry) => gallery ? { ...entry.row, imagePath: entry.image } : entry.row),
    empty: 'Keine Belege für diese Auswahl.',
    actions: [
      ...actions,
      {
        label: 'Belege filtern',
        fields: [
          { key: 'search', label: 'Belege suchen', initial: filters.search },
          { key: 'source', label: 'Quelle', initial: filters.source ?? '', choices: [
            { value: '', label: 'Alle Quellen' }, { value: 'website', label: 'Hier eingereicht' },
            { value: 'campflow', label: 'In CampFlow' },
          ] },
          { key: 'status', label: 'Stand', initial: filters.status ?? '',
            choices: choices(entries.map(({ status }) => status), 'Alle Stände') },
          { key: 'unit', label: 'Kostenstelle', initial: filters.unit ?? '',
            choices: choices(entries.flatMap(({ units }) => units), 'Alle Kostenstellen') },
          { key: 'category', label: 'Kategorie', initial: filters.category ?? '',
            choices: choices(entries.flatMap(({ categories }) => categories), 'Alle Kategorien') },
          { key: 'mine', label: 'Auslagen', initial: filters.mine ?? '', choices: [
            { value: '', label: 'Alle Belege' }, { value: 'yes', label: 'Nur meine Belege' },
          ] },
        ],
        run: async (values) => receiptList(local, campflow, localRow, campflowRow, actions, { ...values, view: filters.view }),
      },
      {
        label: gallery ? 'Listenansicht' : 'Galerieansicht',
        direct: true,
        run: async () => receiptList(local, campflow, localRow, campflowRow, actions, { ...filters, view: gallery ? '' : 'gallery' }),
      },
      pdfAction('Belege als PDF', 'Belege', 'Belege', visible.map(({ row }) => join(row.title, row.subtitle, row.detail))),
    ],
  };
}
