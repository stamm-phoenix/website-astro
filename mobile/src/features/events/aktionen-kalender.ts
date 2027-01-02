import { parseDocument, DomUtils } from 'htmlparser2';
import type { StaffAktion } from 'api/lib/aktionen-model';
import { request } from '../../connection/api';
import type { Action, Field } from '../model';
import { plainTextHtml } from './labels';

export const calendarPath = '/api/intern/pflege/aktionen';

export interface Calendar {
  items: StaffAktion[];
  stufen: string[];
}

export function descriptionText(html: string): string {
  return DomUtils.textContent(parseDocument(html.replace(/<br\s*\/?>|<\/p>/gi, '\n'))).trim();
}

export function calendarEditor(stages: string[], entry?: StaffAktion): Action {
  const initial = descriptionText(entry?.description ?? '');
  const fields: Field[] = [
    ...(entry?.campflowId ? [] : [
      { key: 'title', label: 'Titel', required: true, initial: entry?.title },
      { key: 'start', label: 'Startdatum', required: true, initial: entry?.start, placeholder: 'JJJJ-MM-TT' },
      { key: 'end', label: 'Enddatum', initial: entry?.end, placeholder: 'JJJJ-MM-TT' },
      { key: 'link', label: 'Anmeldelink', initial: entry?.link },
    ]),
    ...stages.map((stage, index) => ({
      key: `stage${index}`, label: stage, initial: entry?.stufen.includes(stage) ? 'yes' : 'no',
      choices: [{ value: 'yes', label: 'Anzeigen' }, { value: 'no', label: 'Ausblenden' }],
    })),
    { key: 'description', label: 'Beschreibung', initial, multiline: true },
    { key: 'meetingPoint', label: 'Treffpunkt', initial: entry?.meetingPoint },
    { key: 'packing', label: 'Packliste (je Zeile ein Eintrag)', initial: entry?.packingList?.join('\n'), multiline: true },
  ];
  return {
    label: entry ? 'Stufen und Text bearbeiten' : 'Eintrag anlegen',
    confirm: entry ? undefined : 'Diesen Eintrag im Kalender veröffentlichen?',
    fields,
    run: async (values) => {
      const stufen = stages.filter((_, index) => values[`stage${index}`] === 'yes');
      if (!stufen.length) throw new Error('Wähle mindestens eine Stufe aus.');
      const description = values.description ?? '';
      const body = {
        campflowId: entry?.campflowId ?? null,
        title: entry?.campflowId ? entry.title : values.title,
        start: entry?.campflowId ? entry.start : values.start,
        end: entry?.campflowId ? entry.end : values.end || values.start,
        link: entry?.campflowId ? entry.link : values.link,
        description: description === initial ? entry?.description ?? '' : plainTextHtml(description),
        meetingPoint: values.meetingPoint,
        packingList: (values.packing ?? '').split('\n').map((item) => item.trim()).filter(Boolean),
        downloadIds: entry?.downloadIds ?? [],
        stufen, etag: entry?.etag,
      };
      await request(entry ? `${calendarPath}/${encodeURIComponent(entry.id)}` : calendarPath, {
        method: entry ? 'PATCH' : 'POST', body,
      });
      return entry ? 'Kalendereintrag gespeichert.' : 'Kalendereintrag angelegt.';
    },
  };
}

export function removeCalendarEntry(entry: StaffAktion): Action {
  return {
    label: 'Eintrag aus Kalender entfernen',
    confirm: `„${entry.title}“ aus dem öffentlichen Kalender entfernen?`,
    run: async () => {
      await request(`${calendarPath}/${encodeURIComponent(entry.id)}`, { method: 'DELETE', etag: entry.etag });
      return 'Kalendereintrag entfernt.';
    },
  };
}
