import type { Beitrag, BeitragSammlung, Beitraege } from 'api/lib/beitraege-model';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { campflowStand, date, euro, join } from './format';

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
    open: async () => ({
      title: batch.name,
      rows: fees.map((fee) => feeRow(fee)),
      empty: 'Diese Sammlung enthält keine Beiträge.',
    }),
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
    description: campflowStand(data.loadedAt),
    rows: [
      { title: 'Meine offenen Beiträge', open: ownContributions },
      ...data.batches.map((batch) => groupRow(batch, byBatch.get(batch.id) ?? [])),
      ...(ungrouped.length ? [{
        title: 'Beiträge ohne Sammlung',
        open: async () => ({ title: 'Beiträge ohne Sammlung', rows: ungrouped.map((fee) => feeRow(fee)) }),
      }] : []),
    ],
    actions: [{ label: 'Aus CampFlow neu laden', run: () => contributions(true) }],
  };
}
