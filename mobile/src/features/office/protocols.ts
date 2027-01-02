import type {
  ProtokollEditorDetail, ProtokollEditorOverview, ProtokollEditorStatus,
  ProtokollFreigabeResponse, ProtokollPunkt,
} from 'api/lib/protokoll-editor-model';
import type { StaffProtokoll } from 'api/lib/protokolle-model';
import { protocolEditorId, request } from '../../connection/api';
import { downloadFile } from '../../platform/files';
import type { Action, Row, Section } from '../model';
import { dateInput, day } from './text';
import {
  addPoint, changePoint, editMeeting, protocolEditor as editor, protocolMail, protocolPdf,
  protocolReader as reader, saveProtocol, versions,
} from './protocol-tools';

const archive = '/api/intern/pflege/protokolle';
const statuses: Record<ProtokollEditorStatus, string> = {
  entwurf: 'Entwurf', review: 'Im Review', freigegeben: 'Freigegeben', verschickt: 'Verschickt',
};

function editPoint(detail: ProtokollEditorDetail, point: ProtokollPunkt, token: string): Action {
  return {
    label: 'Tagesordnungspunkt bearbeiten',
    fields: [
      { key: 'title', label: 'Titel', initial: point.titel, required: true },
      { key: 'text', label: 'Notizen · Markdown', initial: point.text, multiline: true },
    ],
    async run(values) {
      const punkte = changePoint(detail.inhalt.punkte, point.id, (item) => [
        { ...item, titel: values.title.trim(), text: values.text },
      ]);
      await saveProtocol(detail, token, {
        aktiverPunkt: point.id, inhalt: { ...detail.inhalt, punkte },
      });
      return 'Tagesordnungspunkt gespeichert.';
    },
  };
}

function pointRow(
  point: ProtokollPunkt,
  detail: ProtokollEditorDetail,
  token?: string,
): Row {
  return {
    title: point.titel,
    subtitle: point.aktion?.titel || point.projekt?.titel || day(point.zeitraum?.start),
    open: async () => pointDetail(point, detail, token),
  };
}

function pointDetail(
  point: ProtokollPunkt,
  detail: ProtokollEditorDetail,
  token = detail.status === 'entwurf' && (!detail.sperre || detail.sperre.expired) ? protocolEditorId() : undefined,
): Section {
  return {
    reload: async () => {
      const updated = await request<ProtokollEditorDetail>(`${reader}/${detail.id}`);
      const points = updated.inhalt.punkte.flatMap((item) => [item, ...item.unterpunkte]);
      const found = points.find((item) => item.id === point.id);
      if (!found) throw new Error('Diesen Tagesordnungspunkt gibt es nicht mehr.');
      return pointDetail(found, updated);
    },
    title: point.titel,
    description: point.text || undefined,
    actions: token ? [
      editPoint(detail, point, token),
      ...(detail.inhalt.punkte.some(({ id }) => id === point.id) ? [addPoint(detail, token, point)] : []),
    ] : [],
    empty: point.text ? 'Keine Aufgaben oder Unterpunkte.' : 'Keine Notizen.',
    rows: [
      ...point.aufgaben.map((task) => ({
        title: task.titel,
        subtitle: task.zustaendig.map(({ name }) => name).join(', ') || 'Ohne Zuständigkeit',
        detail: task.faellig ? `Fällig am ${day(task.faellig)}` : undefined,
      })),
      ...point.offeneAufgaben.map((task) => ({
        title: task.titel,
        subtitle: task.erledigt ? 'Erledigt' : 'Offen',
        detail: task.zustaendig.map(({ name }) => name).join(', ') || undefined,
      })),
      ...point.termine.map((appointment) => ({
        title: appointment.titel,
        subtitle: [day(appointment.datum), appointment.uhrzeit, appointment.ort].filter(Boolean).join(' · '),
      })),
      ...point.unterpunkte.map((child) => pointRow(child, detail, token)),
    ],
  };
}

function reviewActions(detail: ProtokollEditorDetail, login?: string): Action[] {
  const own = !!login && detail.createdBy.trim().toLowerCase() === login.trim().toLowerCase();
  const path = `${editor}/${detail.id}/review`;
  const draft = detail.status === 'entwurf' && (!detail.sperre || detail.sperre.expired);
  if (!draft && detail.status !== 'review') return [];
  return [
    ...(draft ? [{
      label: 'Zum Review geben',
      confirm: 'Das Protokoll geht ins Review. Bis zur Rückgabe ist der Entwurf gesperrt.',
      async run() {
        await request(path, { method: 'POST', body: { action: 'review', etag: detail.etag } });
        return 'Protokoll ins Review gegeben.';
      },
    }] : []),
    {
      label: draft ? 'Ohne Prüfung freigeben' : 'Freigeben',
      confirm: own
        ? 'Du gibst dein eigenes Protokoll ohne zweite Person frei. Vereinbarte Aufgaben werden angelegt.'
        : 'Das Protokoll wird freigegeben. Vereinbarte Aufgaben werden angelegt.',
      async run() {
        const { aufgaben } = await request<ProtokollFreigabeResponse>(path, {
          method: 'POST', body: { action: 'approve', etag: detail.etag, ownConfirmed: own },
        });
        return aufgaben ? `Protokoll freigegeben. Neue Aufgaben: ${aufgaben}.` : 'Protokoll freigegeben.';
      },
    },
    ...(draft ? [] : [{
      label: 'Zurückgeben',
      confirm: 'Das Protokoll wird wieder zum Entwurf. Die Rückmeldung kann per E-Mail verschickt werden.',
      fields: [{ key: 'note', label: 'Rückmeldung', required: true, multiline: true }],
      async run(values: Record<string, string>) {
        const { mailSent } = await request<{ mailSent: boolean }>(path, {
          method: 'POST', body: { action: 'reject', etag: detail.etag, note: values.note.trim() },
        });
        return mailSent ? 'Protokoll zurückgegeben und Rückmeldung verschickt.' : 'Protokoll zurückgegeben. Keine E-Mail verschickt.';
      },
    }]),
  ];
}

export async function protocolDetail(id: number, login?: string): Promise<Section> {
  const detail = await request<ProtokollEditorDetail>(`${reader}/${id}`);
  const { kopf, naechsteSitzung, punkte } = detail.inhalt;
  const list = (people: { name: string }[]): string => people.map(({ name }) => name).join(', ');
  const locked = !!detail.sperre && !detail.sperre.expired;
  const token = detail.status === 'entwurf' && !locked ? protocolEditorId() : undefined;
  const reload = (): Promise<Section> => protocolDetail(id, login);
  const final = detail.status === 'freigegeben' || detail.status === 'verschickt';
  const next = [day(naechsteSitzung.datum), naechsteSitzung.uhrzeit, naechsteSitzung.ort].filter(Boolean);
  return {
    reload,
    title: detail.title,
    description: [
      [day(detail.date), statuses[detail.status]].filter(Boolean).join(' · '),
      locked ? `In Bearbeitung: ${detail.sperre?.name}` : '',
      detail.reviewNote ? `Rückmeldung: ${detail.reviewNote}` : '',
      detail.versand ? `${detail.versand.state === 'sent' ? 'Verschickt' : 'Versand unklar'} · ${day(detail.versand.at)}` : '',
    ].filter(Boolean).join('\n\n'),
    actions: [
      ...reviewActions(detail, login),
      ...(token ? [editMeeting(detail, token), addPoint(detail, token)] : []),
      protocolPdf(`${reader}/${id}/pdf`, detail.ablage?.fileName ?? `${detail.date} ${detail.title}.pdf`,
        final ? 'PDF herunterladen' : 'PDF-Vorschau speichern'),
      versions(detail, token),
      ...(detail.status === 'freigegeben' && detail.sendingConfigured ? [protocolMail(detail, reload)] : []),
      ...(detail.canDelete && !locked ? [{
        label: 'Entwurf löschen',
        confirm: `„${detail.title}“ und alle gesicherten Versionen werden gelöscht.`,
        async run() {
          await request(`${editor}/${id}`, { method: 'DELETE' });
          return { title: detail.title, description: 'Entwurf gelöscht.', rows: [], empty: '' };
        },
      }] : []),
    ],
    rows: [
      {
        title: 'Sitzung',
        subtitle: [kopf.beginn, kopf.ende].filter(Boolean).join('–') || undefined,
        detail: [
          list(kopf.sitzungsleitung) && `Sitzungsleitung: ${list(kopf.sitzungsleitung)}`,
          list(kopf.protokollant) && `Protokoll: ${list(kopf.protokollant)}`,
          list(kopf.teilnehmende.filter(({ status }) => status === 'anwesend')) &&
            `Anwesend: ${list(kopf.teilnehmende.filter(({ status }) => status === 'anwesend'))}`,
          list(kopf.teilnehmende.filter(({ status }) => status === 'entschuldigt')) &&
            `Entschuldigt: ${list(kopf.teilnehmende.filter(({ status }) => status === 'entschuldigt'))}`,
          kopf.externe && `Gäste: ${kopf.externe}`,
        ].filter(Boolean).join('\n') || undefined,
      },
      ...punkte.map((point) => pointRow(point, detail, token)),
      ...(next.length ? [{ title: 'Nächste Sitzung', detail: next.join(' · ') }] : []),
    ],
  };
}

function createProtocol(overview: ProtokollEditorOverview): Action {
  return {
    label: 'Protokoll anlegen',
    fields: [
      { key: 'title', label: 'Titel', initial: overview.defaultTitle, required: true },
      { key: 'date', label: 'Sitzungsdatum · JJJJ-MM-TT', initial: overview.today, required: true },
      { key: 'start', label: 'Beginn · HH:MM' },
    ],
    async run(values) {
      const beginn = values.start.trim();
      if (beginn && !/^([01]\d|2[0-3]):[0-5]\d$/.test(beginn)) {
        throw new Error('Gib den Beginn im Format HH:MM ein.');
      }
      await request(editor, {
        method: 'POST', body: { title: values.title.trim(), date: dateInput(values.date), beginn },
      });
      return 'Protokoll angelegt.';
    },
  };
}

function createWordProtocol(defaultTitle: string, today: string): Action {
  return {
    label: 'Word-Datei anlegen',
    fields: [
      { key: 'title', label: 'Titel', initial: defaultTitle, required: true },
      { key: 'date', label: 'Sitzungsdatum · JJJJ-MM-TT', initial: today, required: true },
    ],
    async run(values) {
      const title = values.title.trim().replace(/\s+/g, ' ');
      if (!title || title.length > 80) throw new Error('Gib einen Titel mit höchstens 80 Zeichen ein.');
      if (/["*:<>?/\\|#%]/.test(title)) throw new Error('Der Titel enthält ein unzulässiges Zeichen.');
      await request(archive, {
        method: 'POST', body: { title, date: dateInput(values.date) },
      });
      return `Protokoll „${title}“ angelegt.`;
    },
  };
}

async function archived(today: string): Promise<Section> {
  const data = await request<{ items: StaffProtokoll[]; configured: boolean; defaultTitle: string }>(archive);
  return {
    reload: () => archived(today),
    title: 'Dateiarchiv',
    empty: data.configured ? 'Keine Protokolldateien.' : 'Die Protokoll-Ablage ist nicht erreichbar.',
    actions: data.configured ? [createWordProtocol(data.defaultTitle, today)] : [],
    rows: data.items.map((item) => ({
      title: item.title,
      subtitle: [day(item.date), item.status].filter(Boolean).join(' · '),
      open: async () => {
        const isText = /\.txt$/i.test(item.fileName);
        const filePath = `${archive}/${encodeURIComponent(item.id)}/pdf`;
        const text = isText
          ? (await request<{ text: string }>(`${archive}/${encodeURIComponent(item.id)}/vorschau`)).text
          : undefined;
        const next = item.terminStale ? null : item.termin?.confirmed;
        return {
          title: item.title,
          description: text,
          actions: isText ? [{
            label: 'Textdatei speichern',
            async run() {
              return await downloadFile(filePath, item.fileName, 'text/plain') ? 'Datei gespeichert.' : 'Speichern abgebrochen.';
            },
          }] : [protocolPdf(filePath, item.fileName.replace(/\.docx$/i, '.pdf'), 'PDF herunterladen')],
          rows: [
            { title: item.fileName, subtitle: item.status, detail: item.reviewNote || undefined },
            ...(next ? [{ title: 'Nächste Sitzung', detail: [day(next.date), next.time, next.place].filter(Boolean).join(' · ') }] : []),
          ],
        };
      },
    })),
  };
}

export async function protocols(login?: string): Promise<Section> {
  const overview = await request<ProtokollEditorOverview>(reader);
  return {
    actions: [createProtocol(overview)],
    rows: [
      ...overview.protokolle.map((item) => ({
        title: item.title,
        subtitle: [day(item.date), statuses[item.status]].filter(Boolean).join(' · '),
        detail: item.writer ? `In Bearbeitung: ${item.writer}` : undefined,
        open: () => protocolDetail(item.id, login),
      })),
      { title: 'Dateiarchiv', open: () => archived(overview.today) },
    ],
  };
}
