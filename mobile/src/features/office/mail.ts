import type {
  KonversationDetail, KonversationZeile, PostfachAnsicht, PostfachPerson, PostfachStart, PostfachStatus,
} from 'api/lib/postfach-model';
import { request } from '../../connection/api';
import { downloadFile } from '../../platform/files';
import type { Action, Row, Section } from '../model';
import { day, plainHtml } from './text';

const base = '/api/intern/postfach';
const statusLabels: Record<PostfachStatus, string> = {
  neu: 'Neu', handlungsbedarf: 'Handlungsbedarf', erledigt: 'Erledigt',
};
const statusActions: Record<PostfachStatus, string> = {
  neu: 'Wieder neu', handlungsbedarf: 'Handlungsbedarf markieren', erledigt: 'Erledigen und archivieren',
};
const assignmentChoices = [
  { label: 'Alle', value: 'alle' },
  { label: 'Ich', value: 'mir' },
  { label: 'Niemand', value: 'niemand' },
];

export function filterMail(data: PostfachAnsicht, status: string, assignment: string): KonversationZeile[] {
  return data.konversationen.filter((item) =>
    (status === 'alle' || item.status === status) &&
    (assignment === 'alle' ||
      (assignment === 'niemand' && !item.zustaendig) ||
      (assignment === 'mir' && item.zustaendig?.login?.toLowerCase() === data.ich.toLowerCase()))
  );
}

function assignmentAction(path: string, id: string, ich: string): Action {
  const load = async (): Promise<Section> => {
    const current = await request<KonversationDetail>(`${path}/konversation?id=${encodeURIComponent(id)}`);
    if (!current.vollstaendig) throw new Error('Diese Unterhaltung ist zu lang, um die Zuständigkeit hier zu ändern.');
    const { personen } = await request<{ personen: PostfachPerson[] }>(`${path}/personen`);
    return {
      reload: load,
      title: 'Zuständigkeit ändern',
      description: current.konversation.zustaendig?.name ?? 'Niemand zuständig',
      empty: 'Keine weiteren Personen verfügbar.',
      rows: [
        ...personen.map((person) => ({
          title: person.name,
          subtitle: person.login.toLowerCase() === ich.toLowerCase() ? 'Ich' : person.login,
          actions: [assign(path, current.konversation, person)],
        })),
        ...(current.konversation.zustaendig ? [{
          title: 'Niemand',
          actions: [assign(path, current.konversation)],
        }] : []),
      ],
    };
  };
  return {
    label: 'Zuständigkeit ändern',
    run: load,
  };
}

function assign(path: string, item: KonversationZeile, person?: PostfachPerson): Action {
  return {
    label: person ? 'Zuweisen' : 'Zuständigkeit entfernen',
    confirm: person
      ? `„${item.betreff || 'Ohne Betreff'}“ wird ${person.name} zugewiesen.`
      : 'Die Unterhaltung ist anschließend niemandem zugewiesen.',
    async run() {
      const { benachrichtigt } = await request<{ benachrichtigt: boolean }>(`${path}/zustaendig`, {
        method: 'PUT',
        body: { konversation: item.id, login: person?.login ?? null, vorher: item.zustaendig?.name ?? null },
      });
      if (!person) return 'Zuständigkeit entfernt.';
      return benachrichtigt ? 'Zuständigkeit gespeichert und Benachrichtigung verschickt.' : 'Zuständigkeit gespeichert.';
    },
  };
}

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

async function conversation(path: string, id: string, ich: string): Promise<Section> {
  const detail = await request<KonversationDetail>(`${path}/konversation?id=${encodeURIComponent(id)}`);
  const item = detail.konversation;
  return {
    reload: () => conversation(path, id, ich),
    title: item.betreff || 'Ohne Betreff',
    description: [
      statusLabels[item.status],
      item.zustaendig?.name,
      detail.vollstaendig ? '' : 'Es sind weitere Nachrichten vorhanden.',
    ].filter(Boolean).join(' · '),
    actions: detail.vollstaendig
      ? [...(item.am ? [statusAction(path, item)] : []), assignmentAction(path, id, ich)]
      : [],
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
          ...message.anhaenge.map((file) => ({
            title: file.name,
            subtitle: 'Anhang',
            actions: file.herunterladbar ? [{
              label: 'Anhang speichern',
              async run() {
                const url = `${path}/anhang?nachricht=${encodeURIComponent(message.id)}&anhang=${encodeURIComponent(file.id)}`;
                return await downloadFile(url, file.name, file.typ || 'application/octet-stream')
                  ? 'Anhang gespeichert.' : 'Speichern abgebrochen.';
              },
            }] : [],
          })),
        ],
      }),
    })),
  };
}

function mailRow(item: KonversationZeile, mailboxId: string, ich: string): Row {
  return {
    title: item.betreff || 'Ohne Betreff',
    subtitle: [
      item.von.name || item.von.adresse, day(item.am), statusLabels[item.status],
      item.zustaendig?.name, item.hatAnhang ? 'Anhang' : '', item.wichtig ? 'Wichtig' : '',
    ].filter(Boolean).join(' · '),
    detail: item.vorschau || undefined,
    open: () => conversation(`${base}/${encodeURIComponent(mailboxId)}`, item.id, ich),
  };
}

async function mailbox(id: string, status = 'alle', assignment = 'alle'): Promise<Section> {
  const data = await request<PostfachAnsicht>(`${base}/${encodeURIComponent(id)}?frisch=1`);
  const statuses = [{ label: 'Alle', value: 'alle' },
    ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))];
  return {
    reload: () => mailbox(id, status, assignment),
    title: data.postfach.name,
    description: data.begrenzt ? 'Die Liste enthält die neuesten Unterhaltungen.' : undefined,
    empty: 'Keine Unterhaltungen.',
    actions: [{
      label: 'Unterhaltungen filtern',
      fields: [
        { key: 'status', label: 'Stand', choices: statuses, initial: status },
        { key: 'assignment', label: 'Zuständig', choices: assignmentChoices, initial: assignment },
      ],
      async run(values) {
        return mailbox(id, values.status, values.assignment);
      },
    }],
    rows: filterMail(data, status, assignment).map((item) => mailRow(item, data.postfach.id, data.ich)),
  };
}

function forMe(data: PostfachStart): KonversationZeile[] {
  const allowed = new Set(data.postfaecher.filter((item) => !item.gesperrt).map((item) => item.id));
  return data.fuerMich.filter((item) => allowed.has(item.postfach));
}

async function assignedMail(): Promise<Section> {
  const data = await request<PostfachStart>(base);
  return {
    reload: assignedMail,
    title: 'Für mich',
    empty: 'Keine Unterhaltungen für dich.',
    rows: forMe(data).map((item) => mailRow(item, item.postfach, data.ich)),
  };
}

export async function mail(): Promise<Section> {
  const data = await request<PostfachStart>(base);
  const pending = forMe(data);
  return {
    empty: 'Keine verfügbaren Postfächer.',
    rows: [
      ...(pending.length ? [{
        title: 'Für mich',
        subtitle: `${pending.length} Unterhaltungen`,
        open: assignedMail,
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
