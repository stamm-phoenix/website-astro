import type { Beitrag, BeitragSammlung, Beitraege } from 'api/lib/beitraege-model';
import { isErledigt, kostenstellen, matchesFilter, matchesSearch, summen } from '../../modules/generated/web/src/lib/beitraege';
import type { BeitragFilter } from '../../modules/generated/web/src/lib/beitraege';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { campflowStand, date, euro, join } from './format';
import { pdfAction } from '../pdf';

const path = '/api/intern/beitraege';
const statusLabels: Record<Beitrag['status'], string> = {
  paid: 'Bezahlt',
  unpaid: 'Offen',
  partial: 'Teilweise bezahlt',
  refund: 'Erstattung offen',
  cancelled: 'Storniert',
};

interface OwnContributions extends Beitraege {
  ich: Record<string, boolean> | null;
}

function status(fee: Beitrag): string {
  if (fee.status !== 'cancelled' && fee.openCent < 0) return `${euro(-fee.openCent)} zu erstatten`;
  if (fee.status !== 'cancelled' && fee.openCent > 0) return `${euro(fee.openCent)} offen`;
  return statusLabels[fee.status];
}

function feeRow(fee: Beitrag, own = false): Row {
  const title = own ? fee.description || 'Beitrag' : fee.payer || 'Beitrag';
  return {
    title,
    subtitle: join(own ? undefined : fee.description, status(fee)),
    detail: euro(fee.amountCent),
    open: async () => ({
      title,
      description: join(statusLabels[fee.status], date(fee.date)),
      rows: [
        ...(fee.description && !own ? [{ title: 'Beitrag', subtitle: fee.description }] : []),
        { title: fee.status === 'cancelled' ? 'Stornierter Betrag' : 'Fälliger Betrag', detail: euro(fee.status === 'cancelled' ? fee.amountCent : fee.dueCent) },
        { title: 'Bezahlt', subtitle: date(fee.paidAt), detail: euro(fee.paidCent) },
        ...(fee.status !== 'cancelled' && fee.openCent !== 0
          ? [{ title: fee.openCent < 0 ? 'Zu erstatten' : 'Noch offen', detail: euro(Math.abs(fee.openCent)) }]
          : []),
        ...(fee.reference ? [{ title: 'Verwendungszweck', subtitle: fee.reference }] : []),
        ...(fee.costUnit ? [{ title: 'Kostenstelle', subtitle: fee.costUnit.name }] : []),
        ...(fee.category ? [{ title: 'Kategorie', subtitle: fee.category }] : []),
      ],
    }),
  };
}

export function onlyOwnContributions(data: OwnContributions): Beitrag[] {
  return data.fees.filter((fee) => data.ich?.[fee.id] === true);
}

async function ownContributions(): Promise<Section> {
  const data = await request<OwnContributions>(`${path}/meine`);
  const fees = onlyOwnContributions(data);
  const unidentified = data.fees.some((fee) => data.ich?.[fee.id] === undefined);
  const notice = unidentified ? 'Einige Beiträge konnten deinem Konto nicht eindeutig zugeordnet werden.' : undefined;
  return {
    title: 'Meine offenen Beiträge',
    description: join(campflowStand(data.loadedAt), notice),
    rows: fees.map((fee) => feeRow(fee, true)),
    empty: 'Keine offenen Beiträge für dein Konto gefunden.',
  };
}

function groupRow(batch: BeitragSammlung, fees: Beitrag[]): Row {
  const pending = batch.openCent > 0 ? `${euro(batch.openCent)} offen` : undefined;
  const refund = batch.refundCent > 0 ? `${euro(batch.refundCent)} zu erstatten` : undefined;
  return {
    title: batch.name,
    subtitle: join(`${batch.feeCount} ${batch.feeCount === 1 ? 'Beitrag' : 'Beiträge'}`, pending, refund),
    open: async () => feeList(batch.name, fees),
  };
}

const paymentFilters: { value: BeitragFilter; label: string }[] = [
  { value: 'alle', label: 'Alle' }, { value: 'offen', label: 'Noch offen' },
  { value: 'bezahlt', label: 'Bezahlt' }, { value: 'erstatten', label: 'Zu erstatten' },
  { value: 'storniert', label: 'Storniert' },
];

function feeList(title: string, all: Beitrag[], filter: BeitragFilter = 'alle', unit = '', query = ''): Section {
  const fees = all.filter((fee) => matchesFilter(fee, filter) && matchesSearch(fee, query) &&
    (!unit || fee.costUnit?.id === unit));
  const totals = summen(fees);
  return {
    title,
    description: join(`${fees.length} Beiträge`, `${euro(totals.paidCent)} bezahlt`,
      totals.openCent ? `${euro(totals.openCent)} offen` : undefined,
      totals.refundCent ? `${euro(totals.refundCent)} zu erstatten` : undefined),
    rows: fees.map((fee) => feeRow(fee)),
    empty: 'Keine Beiträge für diese Auswahl.',
    actions: [
      {
        label: 'Beiträge filtern',
        fields: [
          { key: 'query', label: 'Name oder Verwendungszweck', initial: query },
          { key: 'filter', label: 'Zahlungsstand', initial: filter, choices: paymentFilters },
          { key: 'unit', label: 'Kostenstelle', initial: unit, choices: [
            { value: '', label: 'Alle Kostenstellen' },
            ...kostenstellen(all).map(({ id, name }) => ({ value: id, label: name })),
          ] },
        ],
        run: async (values) => feeList(title, all, paymentFilters.find(({ value }) => value === values.filter)?.value,
          values.unit, values.query),
      },
      pdfAction('Beiträge als PDF', 'Beiträge', title,
        [title, '', ...fees.map((fee) => join(fee.payer, fee.description, euro(fee.amountCent), status(fee)))]),
    ],
  };
}

export async function contributions(refresh = false): Promise<Section> {
  const data = await request<Beitraege>(`${path}${refresh ? '?refresh=true' : ''}`);
  const byBatch = new Map<string, Beitrag[]>(data.batches.map(({ id }) => [id, []]));
  const ungrouped: Beitrag[] = [];
  for (const fee of data.fees) {
    (byBatch.get(fee.batchId ?? '') ?? ungrouped).push(fee);
  }
  return {
    reload: contributions,
    description: campflowStand(data.loadedAt),
    rows: [
      { title: 'Meine offenen Beiträge', open: ownContributions },
      { title: 'Alle Beiträge', detail: String(data.fees.length), open: async () => feeList('Alle Beiträge', data.fees) },
      ...data.batches.filter((batch) => !isErledigt(batch)).map((batch) => groupRow(batch, byBatch.get(batch.id) ?? [])),
      ...(data.batches.some(isErledigt) ? [{
        title: 'Erledigte Sammlungen',
        open: async () => ({
          title: 'Erledigte Sammlungen',
          rows: data.batches.filter(isErledigt).map((batch) => groupRow(batch, byBatch.get(batch.id) ?? [])),
        }),
      }] : []),
      ...(ungrouped.length ? [{
        title: 'Beiträge ohne Sammlung',
        open: async () => feeList('Beiträge ohne Sammlung', ungrouped),
      }] : []),
    ],
    actions: [{ label: 'Aus CampFlow neu laden', run: () => contributions(true) }],
  };
}
