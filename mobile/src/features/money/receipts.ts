import type { StaffBeleg, BelegStatus } from 'api/lib/beleg-model';
import type { CampflowBeleg } from 'api/lib/campflow-belege-model';
import type { CampflowBelege } from 'api/lib/campflow-belege';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { campflowStand, date, euro, join } from './format';
import { receiptFields, receiptPatch } from './receipt-form';

const path = '/api/intern/pflege/belege';

export function receiptActions(receipt: StaffBeleg): Action[] {
  if (!receipt.editable || receipt.readOnly || receipt.status === 'Angenommen') return [];
  const itemPath = `${path}/${encodeURIComponent(receipt.id)}`;
  const edit = (status: BelegStatus, label: string, confirm?: string): Action => ({
    label,
    confirm,
    fields: receiptFields(receipt),
    run: async (values) => {
      await request(itemPath, { method: 'PATCH', body: receiptPatch(receipt, values, status) });
      return status !== receipt.status ? 'Beleg erneut eingereicht.' : 'Beleg gespeichert.';
    },
  });
  const actions = [edit(receipt.status, 'Beleg bearbeiten')];
  if (receipt.status === 'Abgelehnt') {
    actions.push(edit('Eingereicht', 'Erneut einreichen', 'Die Kasse prüft den Beleg erneut. Beleg einreichen?'));
  }
  if (!receipt.campflow) {
    actions.push({
      label: 'Beleg löschen',
      confirm: `Beleg „${receipt.shop}“ endgültig löschen?`,
      run: async () => {
        await request(itemPath, { method: 'DELETE', etag: receipt.etag });
        return 'Beleg gelöscht.';
      },
    });
  }
  return actions;
}

async function loadLocalReceipt(id: string): Promise<Section> {
  const receipt = (await request<StaffBeleg[]>(path)).find((candidate) => candidate.id === id);
  if (!receipt) return { title: 'Beleg', rows: [], empty: 'Der Beleg ist hier nicht mehr verfügbar.' };
  return {
    reload: () => loadLocalReceipt(id),
    title: receipt.shop,
    description: join(receipt.status, date(receipt.date)),
    rows: [
      { title: receipt.art, detail: euro(receipt.amountCent) },
      ...(receipt.payout ? [{ title: 'Ausgelegt von', subtitle: receipt.paidBy }] : []),
      ...(receipt.kostenstelle || receipt.aktion ? [{ title: 'Kostenstelle', subtitle: receipt.kostenstelle || receipt.aktion }] : []),
      ...(receipt.kategorie ? [{ title: 'Kategorie', subtitle: receipt.kategorie }] : []),
      ...(receipt.note ? [{ title: 'Bemerkung', subtitle: receipt.note }] : []),
      ...(receipt.status === 'Abgelehnt' && receipt.reviewNote ? [{ title: 'Grund der Ablehnung', subtitle: receipt.reviewNote }] : []),
      ...(receipt.campflow?.number ? [{ title: 'Belegnummer in CampFlow', detail: receipt.campflow.number }] : []),
      ...(receipt.submittedByName ? [{ title: 'Eingereicht von', subtitle: receipt.submittedByName }] : []),
    ],
    actions: receiptActions(receipt),
  };
}

function localRow(receipt: StaffBeleg): Row {
  return {
    title: receipt.shop || 'Beleg',
    subtitle: join(receipt.status, date(receipt.date), receipt.kostenstelle || receipt.aktion, receipt.mine ? 'Meine Auslage' : undefined),
    detail: euro(receipt.amountCent),
    open: () => loadLocalReceipt(receipt.id),
  };
}

export function campflowReceiptStatus(receipt: CampflowBeleg): string {
  if (receipt.status === 'unbooked') return 'Noch nicht gebucht';
  if (receipt.status === 'open') return receipt.paidBy ? 'Erstattung offen' : 'Gebucht';
  const settlement = receipt.paidBy ? 'Erstattet' : 'Bezahlt';
  const day = date(receipt.settledAt);
  return day ? `${settlement} am ${day}` : settlement;
}

function campflowRow(receipt: CampflowBeleg): Row {
  const title = receipt.description || receipt.fileName || 'Beleg';
  const subtitle = join(receipt.number, campflowReceiptStatus(receipt), date(receipt.date), receipt.mine ? 'Meine Auslage' : undefined);
  const detail = receipt.status === 'unbooked' && receipt.amountCent === 0 ? undefined : euro(receipt.amountCent);
  return {
    title, subtitle, detail,
    open: async () => ({
      title,
      description: subtitle,
      rows: [
        ...(detail ? [{ title: 'Betrag', detail }] : []),
        ...(receipt.openCent ? [{ title: 'Offener Betrag', detail: euro(Math.abs(receipt.openCent)) }] : []),
        ...(receipt.paidBy ? [{ title: 'Ausgelegt von', subtitle: receipt.paidBy }] : []),
        ...receipt.costUnits.map((unit) => ({ title: 'Kostenstelle', subtitle: unit.name })),
        ...receipt.categories.map((category) => ({ title: 'Kategorie', subtitle: category.name })),
        ...(receipt.viaWebsite ? [{ title: 'Über den Leitendenbereich eingereicht' }] : []),
      ],
      empty: 'Keine weiteren Angaben vorhanden.',
    }),
  };
}

async function campflowReceipts(mine: boolean, local: StaffBeleg[], refresh = false): Promise<Section> {
  const data = await request<CampflowBelege>(`${path}/campflow${refresh ? '?refresh=true' : ''}`);
  const transferred = new Set(local.flatMap((receipt) => receipt.campflow?.number ? [receipt.campflow.number] : []));
  const rows = data.belege
    .filter((receipt) => (!receipt.number || !transferred.has(receipt.number)) && (!mine || receipt.mine || receipt.submittedByMe))
    .map(campflowRow);
  return {
    title: mine ? 'Meine Belege in CampFlow' : 'Belege in CampFlow',
    description: campflowStand(data.loadedAt),
    rows,
    empty: 'Keine Belege gefunden.',
    actions: [{ label: 'Aus CampFlow neu laden', run: () => campflowReceipts(mine, local, true) }],
  };
}

export async function receipts(): Promise<Section> {
  const local = await request<StaffBeleg[]>(path);
  return {
    reload: receipts,
    rows: [
      { title: 'Belege in CampFlow', open: () => campflowReceipts(false, local) },
      { title: 'Meine Belege in CampFlow', open: () => campflowReceipts(true, local) },
      ...local.map(localRow),
    ],
  };
}
