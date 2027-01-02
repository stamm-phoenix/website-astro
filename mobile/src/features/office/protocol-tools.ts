import type {
  ProtokollEditorDetail, ProtokollInhalt, ProtokollPunkt, ProtokollRevision, ProtokollRevisionListItem,
} from 'api/lib/protokoll-editor-model';
import type { ProtokollRecipient } from 'api/lib/protokolle';
import { request } from '../../connection/api';
import { downloadFile } from '../../platform/files';
import type { Action, Row, Section } from '../model';
import { dateInput, day } from './text';

export const protocolReader = '/api/intern/protokoll-editor';
export const protocolEditor = '/api/intern/pflege/protokoll-editor';

interface ProtocolSave {
  inhalt: ProtokollInhalt;
  title?: string;
  date?: string;
  aktiverPunkt?: string;
  sicherung?: 'wiederherstellen';
}

export async function saveProtocol(detail: ProtokollEditorDetail, token: string, changes: ProtocolSave): Promise<void> {
  const path = `${protocolEditor}/${detail.id}`;
  await request(path, {
    method: 'PUT',
    body: { token, etag: detail.etag, title: detail.title, date: detail.date, ...changes },
  });
  await request(`${path}/sperre`, { method: 'DELETE', body: { token } }).catch(() => undefined);
}

export function changePoint(
  points: ProtokollPunkt[],
  id: string,
  edit: (point: ProtokollPunkt) => ProtokollPunkt[],
): ProtokollPunkt[] {
  return points.flatMap((point) => point.id === id
    ? edit(point)
    : [{ ...point, unterpunkte: changePoint(point.unterpunkte, id, edit) }]);
}

function time(value: string): string {
  const input = value.trim();
  if (input && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input)) throw new Error('Gib Uhrzeiten im Format HH:MM ein.');
  return input;
}

export function editMeeting(detail: ProtokollEditorDetail, token: string): Action {
  const { kopf, naechsteSitzung } = detail.inhalt;
  return {
    label: 'Sitzungsdaten bearbeiten',
    fields: [
      { key: 'title', label: 'Titel', initial: detail.title, required: true },
      { key: 'date', label: 'Sitzungsdatum · JJJJ-MM-TT', initial: detail.date, required: true },
      { key: 'start', label: 'Beginn · HH:MM', initial: kopf.beginn },
      { key: 'end', label: 'Ende · HH:MM', initial: kopf.ende },
      { key: 'guests', label: 'Gäste', initial: kopf.externe },
      { key: 'nextDate', label: 'Nächste Sitzung · JJJJ-MM-TT', initial: naechsteSitzung.datum },
      { key: 'nextTime', label: 'Nächste Sitzung · Uhrzeit', initial: naechsteSitzung.uhrzeit },
      { key: 'nextPlace', label: 'Nächste Sitzung · Ort', initial: naechsteSitzung.ort },
    ],
    async run(values) {
      await saveProtocol(detail, token, {
        title: values.title.trim(),
        date: dateInput(values.date),
        inhalt: {
          ...detail.inhalt,
          kopf: { ...kopf, beginn: time(values.start), ende: time(values.end), externe: values.guests.trim() },
          naechsteSitzung: {
            datum: values.nextDate.trim() ? dateInput(values.nextDate) : '',
            uhrzeit: time(values.nextTime),
            ort: values.nextPlace.trim(),
          },
        },
      });
      return 'Sitzungsdaten gespeichert.';
    },
  };
}

export function addPoint(detail: ProtokollEditorDetail, token: string, parent?: ProtokollPunkt): Action {
  return {
    label: parent ? 'Unterpunkt hinzufügen' : 'Tagesordnungspunkt hinzufügen',
    fields: [
      { key: 'title', label: 'Titel', required: true },
      { key: 'text', label: 'Notizen · Markdown', multiline: true },
    ],
    async run(values) {
      const point: ProtokollPunkt = {
        id: `punkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        titel: values.title.trim(), text: values.text, aktion: null, zeitraum: null,
        projekt: null, aufgaben: [], termine: [], offeneAufgaben: [], unterpunkte: [],
      };
      const punkte = parent
        ? changePoint(detail.inhalt.punkte, parent.id, (item) => [{ ...item, unterpunkte: [...item.unterpunkte, point] }])
        : [...detail.inhalt.punkte, point];
      await saveProtocol(detail, token, { inhalt: { ...detail.inhalt, punkte }, aktiverPunkt: point.id });
      return parent ? 'Unterpunkt hinzugefügt.' : 'Tagesordnungspunkt hinzugefügt.';
    },
  };
}

function revisionPoint(point: ProtokollPunkt): Row {
  return {
    title: point.titel,
    open: async () => ({
      title: point.titel, description: point.text, empty: '',
      rows: [
        ...point.aufgaben.map((task) => ({ title: task.titel, subtitle: day(task.faellig) })),
        ...point.termine.map((date) => ({ title: date.titel, subtitle: day(date.datum) })),
        ...point.unterpunkte.map(revisionPoint),
      ],
    }),
  };
}

const reasonLabels: Record<ProtokollRevisionListItem['reason'], string> = {
  speichern: 'Automatisch gesichert',
  uebernahme: 'Vor Übernahme der Bearbeitung',
  ueberschreiben: 'Vor Übernahme einer lokalen Fassung',
  wiederherstellen: 'Vor Wiederherstellen einer älteren Fassung',
  korrektur: 'Vor Übernehmen einer Korrektur',
};

export function versions(detail: ProtokollEditorDetail, token?: string): Action {
  const path = `${protocolReader}/${detail.id}/versionen`;
  return {
    label: 'Versionen',
    async run() {
      const list = await request<ProtokollRevisionListItem[]>(path);
      return {
        title: 'Versionen',
        empty: 'Keine gesicherten Versionen.',
        rows: list.map((item) => ({
          title: [day(item.savedAt), item.savedBy].filter(Boolean).join(' · '),
          subtitle: reasonLabels[item.reason],
          open: async () => {
            const previous = await request<ProtokollRevision>(`${path}/${item.id}`);
            return {
              title: previous.title,
              description: `Sitzung am ${day(previous.date)}`,
              rows: previous.inhalt.punkte.map(revisionPoint),
              actions: token ? [{
                label: 'Version wiederherstellen',
                confirm: 'Die aktuelle Fassung wird gesichert und durch diese Version ersetzt.',
                async run() {
                  await saveProtocol(detail, token, {
                    inhalt: previous.inhalt, title: previous.title, date: previous.date, sicherung: 'wiederherstellen',
                  });
                  return { title: previous.title, description: 'Version wiederhergestellt.', rows: [], empty: '' };
                },
              }] : [],
            };
          },
        })),
      };
    },
  };
}

export function protocolPdf(path: string, name: string, label = 'PDF speichern'): Action {
  return {
    label,
    async run() {
      return await downloadFile(path, name, 'application/pdf') ? 'PDF gespeichert.' : 'Speichern abgebrochen.';
    },
  };
}

interface SendPreview {
  list: (ProtokollRecipient & { ich?: boolean })[];
  version: string;
}

export function protocolMail(detail: ProtokollEditorDetail, reload: () => Promise<Section>): Action {
  const path = `${protocolEditor}/${detail.id}/versand`;
  const retry = detail.versand?.state === 'attempted';
  const load = async (): Promise<Section> => {
    const preview = await request<SendPreview>(path, { method: 'POST', body: { action: 'preview', retry } });
    return {
      title: 'Empfänger*innen prüfen',
      description: retry ? 'Der vorherige Versand ist unklar. Ein erneuter Versand kann zu doppelten Mails führen.' : undefined,
      rows: preview.list.map((person) => ({
        title: person.name || person.email,
        subtitle: person.email,
        detail: [...person.reasons, ...(person.ich ? ['Eigene Adresse'] : [])].join(' · '),
      })),
      actions: [{
        label: 'Protokoll verschicken',
        fields: [
          { key: 'excluded', label: 'Adressen auslassen · eine pro Zeile', multiline: true },
          { key: 'extra', label: 'Weitere Adressen · eine pro Zeile', multiline: true },
        ],
        confirm: retry
          ? 'Das PDF wird erneut als E-Mail verschickt.'
          : 'Das PDF wird an die bestätigten Adressen verschickt.',
        async run(values) {
          const addresses = (value: string): string[] => value.split(/[\r\n]+/).map((part) => part.trim().toLowerCase()).filter(Boolean);
          const excluded = addresses(values.excluded);
          const extra = addresses(values.extra);
          const known = new Set(preview.list.map(({ email }) => email.toLowerCase()));
          if (excluded.some((email) => !known.has(email))) throw new Error('Prüfe die Adressen, die du auslassen willst.');
          const { recipients } = await request<{ recipients: number }>(path, {
            method: 'POST',
            body: { action: 'send', retry, etag: detail.etag, version: preview.version, excluded, extra },
          });
          return { title: 'Protokoll verschickt', description: `An ${recipients} Adressen verschickt.`,
            rows: [{ title: 'Zum Protokoll', open: reload }] };
        },
      }],
    };
  };
  return { label: retry ? 'Versand erneut prüfen' : 'Protokoll verschicken', run: load };
}
