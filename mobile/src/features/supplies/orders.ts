import type {
  SammelAktion,
  SammelBestellung,
  SammelStaffView,
  SammelStatus,
} from 'api/lib/sammelbestellung-model';
import { sammelInstant } from '../../modules/generated/web/src/lib/sammelbestellung';
import { SAMMEL_KATALOG } from '../../modules/generated/web/src/lib/sammelKatalog';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { orderPayment } from './order-payment';
import { dateTime, dateValue, newRequestId, stringValue, yesNo } from './fields';

const path = '/api/intern/pflege/sammelbestellungen';
const allStates: SammelStatus[] = ['Eingereicht', 'Bestellt', 'Eingetroffen', 'Storniert'];
const progressStates: SammelStatus[] = ['Bestellt', 'Eingetroffen'];

function orderStatus(order: SammelBestellung): string {
  return order.submitted ? order.status : 'Noch nicht eingereicht';
}

export function campaignStatus(campaign: SammelAktion, now = new Date()): string {
  if (campaign.archived) return 'Archiviert';
  if (now < new Date(campaign.startsAt)) return 'Geplant';
  return now < new Date(campaign.endsAt) ? 'Offen' : 'Geschlossen';
}

export function euroCents(value: string | undefined): number | null {
  const input = value?.trim() ?? '';
  if (!input) return null;
  const amount = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input);
  const cents = amount ? Number(amount[1]) * 100 + Number((amount[2] ?? '').padEnd(2, '0')) : NaN;
  if (!Number.isSafeInteger(cents) || cents > 10_000_000) {
    throw new Error(
      'Bitte gib einen Betrag von 0 bis 100.000 Euro mit höchstens zwei Nachkommastellen ein.'
    );
  }
  return cents;
}

interface OrderStatusUpdate {
  etag: string;
  status: SammelStatus;
  paid: boolean;
  delivered: boolean;
  totalCents: number | null;
}

function allowedStates(order: SammelBestellung): SammelStatus[] {
  return order.payment?.locked ? progressStates : allStates;
}

function canMarkPaid(order: SammelBestellung): boolean {
  return !order.payment?.locked || order.payment.state === 'created';
}

export function statusUpdate(
  order: SammelBestellung,
  values: Record<string, string>
): OrderStatusUpdate {
  const status = values.status as SammelStatus;
  if (!order.submitted || !allowedStates(order).includes(status)) {
    throw new Error('Bitte wähle einen verfügbaren Bestellstatus.');
  }
  const delivered = values.delivered === 'yes';
  if (delivered && status !== 'Eingetroffen')
    throw new Error('Nur eingetroffene Bestellungen können ausgeliefert werden.');
  return {
    etag: order.etag,
    status,
    paid: canMarkPaid(order) ? values.paid === 'yes' : order.paid,
    delivered,
    totalCents: order.payment?.locked ? order.totalCents : euroCents(values.total),
  };
}

function editStatus(order: SammelBestellung): Action {
  const fields: Field[] = [
    {
      key: 'status',
      label: 'Bestellstatus',
      initial: order.status,
      required: true,
      choices: allowedStates(order).map((value) => ({ label: value, value })),
    },
  ];
  if (!order.payment?.locked)
    fields.push({
      key: 'total',
      label: 'Gesamtbetrag in Euro (inkl. Versand)',
      initial:
        order.totalCents === null ? '' : (order.totalCents / 100).toFixed(2).replace('.', ','),
      placeholder: 'Noch offen',
    });
  if (canMarkPaid(order))
    fields.push({
      key: 'paid',
      label: 'Bezahlt',
      initial: order.paid ? 'yes' : 'no',
      choices: yesNo,
    });
  fields.push({
    key: 'delivered',
    label: 'Ausgeliefert',
    initial: order.delivered ? 'yes' : 'no',
    choices: yesNo,
  });
  return {
    label: 'Bestellstatus bearbeiten',
    fields,
    async run(values) {
      await request(`${path}/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        body: statusUpdate(order, values),
      });
      return 'Bestellstatus gespeichert.';
    },
  };
}

function itemAction(order: SammelBestellung, index: number, excluded: boolean): Action {
  return {
    label: excluded ? 'Artikel ausschließen' : 'Artikel wieder aufnehmen',
    confirm:
      'Der Gesamtbetrag und die Bezahlt-Markierung werden zurückgesetzt. Die bestellende Person bekommt eine E-Mail.',
    fields: [{ key: 'reason', label: 'Begründung für die E-Mail' }],
    async run(values) {
      const result = await request<{ confirmationMailSent: boolean }>(
        `${path}/orders/${encodeURIComponent(order.id)}/item`,
        {
          method: 'PATCH',
          body: {
            etag: order.etag,
            index,
            excluded,
            reason: stringValue(values.reason, 1000, 'Begründung'),
          },
        }
      );
      const saved = excluded ? 'Artikel ausgeschlossen.' : 'Artikel wieder aufgenommen.';
      return result.confirmationMailSent
        ? saved
        : `${saved} Die E-Mail konnte nicht versandt werden.`;
    },
  };
}

function paymentRows(order: SammelBestellung): Row[] {
  if (!order.payment?.locked) return [];
  const { state, reference, requestSentAt } = order.payment;
  const stateText = {
    created: 'Beitrag angelegt',
    prepared: 'Beitrag vorbereitet',
    attempted: 'Status des Beitrags prüfen',
    uncertain: 'Status des Beitrags unklar',
  }[state];
  return [
    { title: 'CampFlow', subtitle: stateText },
    ...(reference ? [{ title: 'Zahlungsreferenz', subtitle: reference }] : []),
    ...(requestSentAt ? [{ title: 'Versand bestätigt', subtitle: dateTime(requestSentAt) }] : []),
  ];
}

function messageOrder(order: SammelBestellung): Action {
  return {
    label: 'Nachricht schreiben',
    confirm: `Nachricht an ${order.name || order.email} senden?`,
    fields: [
      { key: 'subject', label: 'Betreff', required: true },
      { key: 'message', label: 'Nachricht', required: true, multiline: true },
    ],
    async run(values) {
      const message = stringValue(values.message, 5000, 'Nachricht', true)
        .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        .replace(/\r?\n/g, '<br>');
      await request(`${path}/orders/${encodeURIComponent(order.id)}/message`, {
        method: 'POST',
        body: { etag: order.etag, subject: stringValue(values.subject, 150, 'Betreff', true), message },
      });
      return 'Nachricht gesendet.';
    },
  };
}

export function orderSection(order: SammelBestellung): Section {
  const itemsEditable = order.submitted && order.status !== 'Storniert' && !order.payment?.locked;
  return {
    title: order.name || 'Bestellung',
    description: orderStatus(order),
    rows: [
      ...(order.submitted
        ? [
            {
              title: 'Gesamtbetrag',
              subtitle:
                order.totalCents === null
                  ? 'Noch offen'
                  : (order.totalCents / 100).toLocaleString('de-DE', {
                      style: 'currency',
                      currency: 'EUR',
                    }),
            },
            { title: 'Bezahlt', subtitle: order.paid ? 'Ja' : 'Nein' },
            { title: 'Ausgeliefert', subtitle: order.delivered ? 'Ja' : 'Nein' },
            ...paymentRows(order),
            { title: 'Bezahlung verwalten', open: () => orderPayment(order.id) },
          ]
        : []),
      ...order.items.map((item, index) => ({
        title: `${item.quantity} × ${item.name}`,
        subtitle:
          [item.variant, item.excluded && 'Ausgeschlossen', item.excluded?.reason]
            .filter(Boolean)
            .join(' · ') || undefined,
        actions: itemsEditable ? [itemAction(order, index, !item.excluded)] : undefined,
      })),
      ...(order.notes ? [{ title: 'Notizen zur Bestellung', subtitle: order.notes }] : []),
    ],
    actions: order.submitted ? [editStatus(order), messageOrder(order)] : [],
  };
}

function archive(campaign: SammelAktion): Action {
  const archived = !campaign.archived;
  return {
    label: archived ? 'Sammelbestellung archivieren' : 'Sammelbestellung wiederherstellen',
    confirm: archived
      ? 'Sammelbestellung archivieren? Alle Bestellungen bleiben erhalten.'
      : 'Sammelbestellung wiederherstellen? Innerhalb der Bestellfrist können Mitglieder wieder bestellen.',
    async run() {
      await request(`${path}/${encodeURIComponent(campaign.id)}`, {
        method: 'PATCH',
        body: { etag: campaign.etag, archived },
      });
      return archived ? 'Sammelbestellung archiviert.' : 'Sammelbestellung wiederhergestellt.';
    },
  };
}

async function campaignSection(campaignId: string): Promise<Section> {
  const url = `${path}/${encodeURIComponent(campaignId)}`;
  const { campaign, orders } = await request<SammelStaffView>(url);
  return {
    title: campaign.title,
    description: `${campaignStatus(campaign)} · ${dateTime(campaign.startsAt)} bis ${dateTime(campaign.endsAt)}`,
    empty: 'Noch keine Bestellungen.',
    rows: [
      ...(campaign.description ? [{ title: 'Beschreibung', subtitle: campaign.description }] : []),
      ...(campaign.catalog.length
        ? [
            {
              title: 'Artikelkatalog',
              detail: String(campaign.catalog.length),
              open: async () => ({
                title: 'Artikelkatalog',
                rows: campaign.catalog.map((item) => ({
                  title: item.name,
                  subtitle: item.variants.join(' · ') || undefined,
                })),
              }),
            },
          ]
        : []),
      ...orders.map((order) => ({
        title: order.name || 'Bestellung',
        subtitle: orderStatus(order),
        detail: order.submitted
          ? `${order.items.filter((item) => !item.excluded).length} Positionen`
          : undefined,
        async open() {
          const fresh = await request<SammelStaffView>(url);
          const current = fresh.orders.find(({ id }) => id === order.id);
          if (!current) throw new Error('Diese Bestellung gibt es nicht mehr.');
          return orderSection(current);
        },
      })),
    ],
    actions: [archive(campaign)],
  };
}

function campaignInstant(value: string | undefined, label: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(value?.trim() ?? '');
  if (!match)
    throw new Error(`${label}: Bitte Datum und Uhrzeit im Format JJJJ-MM-TT HH:MM eingeben.`);
  const date = dateValue(match[1], label);
  return sammelInstant(`${date}T${match[2]}:${match[3]}`);
}

function createCampaign(): Action {
  let creationKey: string | undefined;
  return {
    label: 'Sammelbestellung anlegen',
    fields: [
      { key: 'title', label: 'Titel', required: true },
      { key: 'description', label: 'Beschreibung', multiline: true },
      { key: 'start', label: 'Beginn (JJJJ-MM-TT HH:MM)', required: true },
      { key: 'end', label: 'Bestellfrist (JJJJ-MM-TT HH:MM)', required: true },
    ],
    confirm: 'Sammelbestellung mit dem Standardkatalog und der angegebenen Bestellfrist anlegen?',
    async run(values) {
      const title = stringValue(values.title, 200, 'Titel', true);
      const description = stringValue(values.description, 2000, 'Beschreibung');
      const startsAt = campaignInstant(values.start, 'Beginn');
      const endsAt = campaignInstant(values.end, 'Bestellfrist');
      if (endsAt <= startsAt) throw new Error('Die Bestellfrist muss nach dem Beginn liegen.');
      creationKey ??= newRequestId();
      await request(path, {
        method: 'POST',
        body: { creationKey, title, description, startsAt, endsAt, catalog: SAMMEL_KATALOG },
      });
      creationKey = undefined;
      return 'Sammelbestellung angelegt.';
    },
  };
}

export async function sammelbestellungen(): Promise<Section> {
  const campaigns = await request<SammelAktion[]>(path);
  return {
    empty: 'Noch keine Sammelbestellungen.',
    actions: [createCampaign()],
    rows: campaigns.map((campaign) => ({
      title: campaign.title,
      subtitle: `Bestellfrist bis ${dateTime(campaign.endsAt)}`,
      detail: campaignStatus(campaign),
      open: () => campaignSection(campaign.id),
    })),
  };
}
