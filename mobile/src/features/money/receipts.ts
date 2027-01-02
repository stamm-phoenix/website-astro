import type { StaffBeleg, BelegStatus } from 'api/lib/beleg-model';
import type { CampflowBeleg } from 'api/lib/campflow-belege-model';
import type { CampflowBelege } from 'api/lib/campflow-belege';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { date, euro, join } from './format';
import { receiptFields, receiptPatch } from './receipt-form';
import { campflowImage, checkRows, createReceipt, receiptImages, receiptsPath as path, replacePhoto } from './receipt-files';
import { selfReceipt } from './self-receipt';
import { receiptList } from './receipt-list';


function reviewAction(receipt: StaffBeleg, status: BelegStatus, label: string): Action {
  return {
    label,
    fields: [{
      key: 'reviewNote', label: 'Bemerkung der Kasse', initial: receipt.reviewNote,
      multiline: true, required: status === 'Abgelehnt',
    }],
    run: async ({ reviewNote }) => {
      const remark = reviewNote?.trim() ?? '';
      if (remark.length > 1000 || (status === 'Abgelehnt' && !remark)) {
        throw new Error('Bitte begründe die Ablehnung mit höchstens 1.000 Zeichen.');
      }
      const result = await request<{ mailed: boolean }>(`${path}/${encodeURIComponent(receipt.id)}`, {
        method: 'PATCH', body: { ...receipt, status, reviewNote: remark },
      });
      if (status === 'Abgelehnt') return result.mailed ? 'Beleg abgelehnt und per E-Mail mitgeteilt.' : 'Beleg abgelehnt.';
      return status === 'Angenommen' ? 'Beleg angenommen.' : 'Beleg steht wieder zur Prüfung.';
    },
  };
}

export function receiptActions(receipt: StaffBeleg, reviewer = false): Action[] {
  if (receipt.readOnly) return [];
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
  const actions: Action[] = [];
  if (reviewer && receipt.status !== 'Angenommen') {
    actions.push(reviewAction(receipt, 'Angenommen', 'Beleg annehmen'));
    if (receipt.status !== 'Abgelehnt') actions.push(reviewAction(receipt, 'Abgelehnt', 'Beleg ablehnen'));
  }
  if (reviewer && receipt.status === 'Angenommen') {
    if (receipt.campflow?.state !== 'Gestartet' && receipt.campflow?.state !== 'Hochgeladen') {
      actions.push(reviewAction(receipt, 'Eingereicht', 'Annahme zurücknehmen'));
    }
    if (receipt.campflow?.state !== 'Hochgeladen' &&
        (receipt.campflow?.state === 'Gestartet' || (receipt.kostenstelle && receipt.kategorie))) {
      actions.push({
        label: 'Nach CampFlow übertragen',
        confirm: 'Beleg nach CampFlow übertragen und nach erfolgreicher Übertragung hier entfernen?',
        run: async () => {
          const result = await request<{ campflow: { state: string; number: string | null }; deleted: boolean }>(
            `${itemPath}/campflow`, { method: 'POST', body: { etag: receipt.etag } }
          );
          if (result.campflow.state !== 'Hochgeladen') return 'Die Übertragung läuft. Lade den Beleg gleich neu.';
          return result.deleted ? 'Beleg nach CampFlow übertragen.' :
            'Beleg nach CampFlow übertragen. Hier liegt noch eine neuere Fassung.';
        },
      });
    }
  }
  if (receipt.editable && receipt.status !== 'Angenommen') {
    actions.push(edit(receipt.status, 'Beleg bearbeiten'), replacePhoto(receipt));
    if (receipt.status === 'Abgelehnt') {
      actions.push(reviewer ? reviewAction(receipt, 'Eingereicht', 'Erneut einreichen') :
        edit('Eingereicht', 'Erneut einreichen', 'Die Kasse prüft den Beleg erneut. Beleg einreichen?'));
    }
  }
  if ((reviewer || (receipt.editable && receipt.status !== 'Angenommen')) && !receipt.campflow) {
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

async function loadLocalReceipt(id: string, reviewer: boolean): Promise<Section> {
  const receipt = (await request<StaffBeleg[]>(path)).find((candidate) => candidate.id === id);
  if (!receipt) return { title: 'Beleg', rows: [], empty: 'Der Beleg ist hier nicht mehr verfügbar.' };
  return {
    reload: () => loadLocalReceipt(id, reviewer),
    title: receipt.shop,
    description: join(receipt.status, date(receipt.date)),
    rows: [
      ...(receipt.hasImage ? [{ title: 'Belegbild', imagePath: `${path}/${encodeURIComponent(id)}/foto` }] : []),
      { title: receipt.art, detail: euro(receipt.amountCent) },
      ...(receipt.payout ? [{ title: 'Ausgelegt von', subtitle: receipt.paidBy }] : []),
      ...(receipt.kostenstelle || receipt.aktion ? [{ title: 'Kostenstelle', subtitle: receipt.kostenstelle || receipt.aktion }] : []),
      ...(receipt.kategorie ? [{ title: 'Kategorie', subtitle: receipt.kategorie }] : []),
      ...(receipt.note ? [{ title: 'Bemerkung', subtitle: receipt.note }] : []),
      ...(receipt.reviewNote ? [{ title: 'Bemerkung der Kasse', subtitle: receipt.reviewNote }] : []),
      ...checkRows(receipt.aiCheck),
      ...(receipt.campflow ? [{ title: 'Übertragung nach CampFlow', subtitle: join(receipt.campflow.state, receipt.campflow.error) }] : []),
      ...(receipt.campflow?.number ? [{ title: 'Belegnummer in CampFlow', detail: receipt.campflow.number }] : []),
      ...(receipt.submittedByName ? [{ title: 'Eingereicht von', subtitle: receipt.submittedByName }] : []),
    ],
    actions: [...receiptActions(receipt, reviewer), ...receiptImages(receipt)],
  };
}

function localRow(receipt: StaffBeleg, reviewer: boolean): Row {
  return {
    title: receipt.shop || 'Beleg',
    subtitle: join(receipt.status, date(receipt.date), receipt.kostenstelle || receipt.aktion, receipt.mine ? 'Meine Auslage' : undefined),
    detail: euro(receipt.amountCent),
    open: () => loadLocalReceipt(receipt.id, reviewer),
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
        ...(receipt.pages ? Array.from({ length: Math.min(100, receipt.pages) }, (_, index) => ({
          title: `Seite ${index + 1}`,
          open: async () => ({
            title: `Seite ${index + 1}`,
            rows: [{
              title: 'Belegbild',
              imagePath: `/api/intern/abrechnung/belege/${encodeURIComponent(receipt.number ?? receipt.id)}/bild?page=${index + 1}`,
            }],
            actions: [campflowImage(receipt.number ?? receipt.id, index + 1)],
          }),
        })) : []),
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

export async function receipts(): Promise<Section> {
  const [local, role, campflow] = await Promise.all([
    request<StaffBeleg[]>(path),
    request<{ reviewer: boolean }>(`${path}/rolle`).catch(() => ({ reviewer: false })),
    request<CampflowBelege>(`${path}/campflow`).catch(() => null),
  ]);
  const actions: Action[] = [
    createReceipt('Ausgabe', receipts), createReceipt('Einnahme', receipts),
    { label: 'Eigenbeleg erstellen', run: selfReceipt },
    { label: 'Aus CampFlow neu laden', run: async () => {
      await request<CampflowBelege>(`${path}/campflow?refresh=true`);
      return 'Belege neu geladen.';
    } },
  ];
  return {
    ...receiptList(local, campflow, (receipt) => localRow(receipt, role.reviewer), campflowRow, actions),
    reload: receipts,
  };
}
