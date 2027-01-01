import type {
  KonversationDetail, KonversationZeile, PostfachAnsicht, PostfachStart, PostfachStatus,
} from 'api/lib/postfach-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { day, plainHtml } from './text';

const base = '/api/intern/postfach';
const statusLabels: Record<PostfachStatus, string> = {
  neu: 'Neu', handlungsbedarf: 'Handlungsbedarf', erledigt: 'Erledigt',
};
const statusActions: Record<PostfachStatus, string> = {
  neu: 'Wieder neu', handlungsbedarf: 'Handlungsbedarf markieren', erledigt: 'Erledigen und archivieren',
};

function statusAction(path: string, item: KonversationZeile): Action {
  const choices = (Object.keys(statusLabels) as PostfachStatus[])
    .filter((status) => status !== item.status)
    .map((status) => ({ label: statusActions[status], value: status }));
  return {
    label: 'Stand ändern',
    confirm: 'Der Stand wird auch im gemeinsamen Postfach geändert.',
    fields: [{ key: 'status', label: 'Neuer Stand', choices, required: true }],
    async run(values) {
      const status = choices.find(({ value }) => value === values.status)?.value;
      if (!status) throw new Error('Wähle einen Stand.');
      await request(`${path}/status`, {
        method: 'PUT',
        body: { konversation: item.id, status, vorher: item.status, bis: item.am },
      });
      return status === 'erledigt' ? 'Unterhaltung archiviert.' : 'Stand gespeichert.';
    },
  };
}

async function conversation(path: string, id: string): Promise<Section> {
  const detail = await request<KonversationDetail>(`${path}/konversation?id=${encodeURIComponent(id)}`);
  const item = detail.konversation;
  return {
    reload: () => conversation(path, id),
    title: item.betreff || 'Ohne Betreff',
    description: [
      statusLabels[item.status],
      item.zustaendig?.name,
      detail.vollstaendig ? '' : 'Es sind weitere Nachrichten vorhanden.',
    ].filter(Boolean).join(' · '),
    actions: detail.vollstaendig && item.am ? [statusAction(path, item)] : [],
    empty: 'Keine Nachrichten.',
    rows: detail.nachrichten.map((message) => ({
      title: message.von.name || message.von.adresse || 'Unbekannter Absender',
      subtitle: [day(message.am), message.gesendet ? 'Gesendet' : 'Empfangen'].filter(Boolean).join(' · '),
      detail: message.vorschau || undefined,
      open: async () => ({
        title: message.betreff || 'Ohne Betreff',
        description: message.text || (message.html ? plainHtml(message.html) : '') || message.vorschau || undefined,
        rows: [
          { title: 'Von', detail: [message.von.name, message.von.adresse].filter(Boolean).join(' · ') },
          ...(message.an.length ? [{ title: 'An', detail: message.an.map((person) => person.name || person.adresse).join(', ') }] : []),
          ...(message.cc.length ? [{ title: 'Cc', detail: message.cc.map((person) => person.name || person.adresse).join(', ') }] : []),
          ...message.anhaenge.map((file) => ({ title: file.name, subtitle: 'Anhang' })),
        ],
      }),
    })),
  };
}

function mailRow(item: KonversationZeile, mailboxId: string): Row {
  return {
    title: item.betreff || 'Ohne Betreff',
    subtitle: [
      item.von.name || item.von.adresse, day(item.am), statusLabels[item.status], item.hatAnhang ? 'Anhang' : '',
    ].filter(Boolean).join(' · '),
    detail: item.vorschau || undefined,
    open: () => conversation(`${base}/${encodeURIComponent(mailboxId)}`, item.id),
  };
}

async function mailbox(id: string): Promise<Section> {
  const data = await request<PostfachAnsicht>(`${base}/${encodeURIComponent(id)}?frisch=1`);
  return {
    reload: () => mailbox(id),
    title: data.postfach.name,
    description: data.begrenzt ? 'Die Liste enthält die neuesten Unterhaltungen.' : undefined,
    empty: 'Keine Unterhaltungen.',
    rows: data.konversationen.map((item) => mailRow(item, data.postfach.id)),
  };
}

export async function mail(): Promise<Section> {
  const data = await request<PostfachStart>(base);
  const allowed = new Set(data.postfaecher.map((item) => item.id));
  const pending = data.fuerMich.filter((item) => allowed.has(item.postfach));
  return {
    empty: 'Keine verfügbaren Postfächer.',
    rows: [
      ...(pending.length ? [{
        title: 'Für mich',
        subtitle: `${pending.length} Unterhaltungen`,
        open: async () => ({ title: 'Für mich', rows: pending.map((item) => mailRow(item, item.postfach)) }),
      }] : []),
      ...data.postfaecher.map((item) => ({
        title: item.name,
        subtitle: item.gesperrt ? 'Kein Zugriff' : item.fehler ? 'Gerade nicht erreichbar' : `${item.neu} neu · ${item.mirZugewiesen} mir zugewiesen`,
        detail: item.address,
        open: item.gesperrt ? undefined : () => mailbox(item.id),
      })),
    ],
  };
}
