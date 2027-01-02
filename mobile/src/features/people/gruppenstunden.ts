import { plainHtml as descriptionText } from '../plainText';
import type { GruppenstundenException } from 'api/lib/gruppenstunden-exception-model';
import type { StaffGruppenstunde } from 'api/lib/gruppenstunden-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { berlinToday, choices, dayLabel, details, isDay, stufen } from './presentation';

const path = '/api/intern/pflege/gruppenstunden';

interface Gruppenstunde extends StaffGruppenstunde {
  leitende: { name: string }[];
}

interface Gruppenstunden {
  stufen: string[];
  weekdays: string[];
  items: Gruppenstunde[];
}

function descriptionHtml(value: string): string {
  return value
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br>');
}

function stageOptions(data: Gruppenstunden, item?: Gruppenstunde): string[] {
  if (item) return [item.stufe];
  const taken = new Set(data.items.map(({ stufe }) => stufe));
  return data.stufen.filter((stufe) => !taken.has(stufe));
}

function splitTime(time: string): [string, string] {
  const match = /(\d{1,2}):(\d{2}).*?(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return ['', ''];
  return [`${match[1].padStart(2, '0')}:${match[2]}`, `${match[3].padStart(2, '0')}:${match[4]}`];
}

function schedule(data: Gruppenstunden, item?: Gruppenstunde): Action {
  const title = item ? 'Gruppenstunde bearbeiten' : 'Gruppenstunde anlegen';
  const original = descriptionText(item?.description ?? '');
  const stages = stageOptions(data, item);
  const weekday = item?.weekday.trim();
  const normalWeekday = weekday ? data.weekdays.find((day) =>
    day.toLowerCase().startsWith(weekday.toLowerCase()),
  ) ?? weekday : undefined;
  const [start, end] = splitTime(item?.time ?? '');
  const weekdays = Array.from(
    new Set([...data.weekdays, ...(normalWeekday ? [normalWeekday] : [])]),
  );
  return {
    label: title,
    confirm: 'Die Angaben zur Gruppenstunde auf der Website veröffentlichen?',
    fields: [
      {
        key: 'stufe',
        label: 'Stufe',
        choices: choices(stages),
        required: true,
        initial: item?.stufe ?? stages[0],
      },
      {
        key: 'weekday',
        label: 'Wochentag',
        choices: choices(weekdays),
        required: true,
        initial: normalWeekday,
      },
      { key: 'start', label: 'Beginn', required: true, initial: start, placeholder: 'HH:MM' },
      { key: 'end', label: 'Ende', required: true, initial: end, placeholder: 'HH:MM' },
      { key: 'location', label: 'Treffpunkt', required: true, initial: item?.location },
      { key: 'ageRange', label: 'Alter', initial: item?.ageRange },
      { key: 'description', label: 'Beschreibung (Klartext)', multiline: true, initial: original },
    ],
    async run(values) {
      const start = values.start?.trim() ?? '';
      const end = values.end?.trim() ?? '';
      const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!timePattern.test(start) || !timePattern.test(end))
        throw new Error('Gib Beginn und Ende als Uhrzeit ein (HH:MM).');
      if (end <= start) throw new Error('Das Ende muss nach dem Beginn liegen.');
      if (!stages.includes(values.stufe)) throw new Error('Wähle eine verfügbare Stufe aus.');
      const description = values.description ?? '';
      const body = {
        stufe: values.stufe,
        weekday: values.weekday,
        time: `${start} – ${end} Uhr`,
        location: values.location?.trim(),
        ageRange: values.ageRange?.trim() ?? '',
        description:
          description === original ? (item?.description ?? '') : descriptionHtml(description),
        etag: item?.etag,
      };
      await request(item ? `${path}/${item.id}` : path, { method: item ? 'PATCH' : 'POST', body });
      return item ? 'Gruppenstunde gespeichert.' : 'Gruppenstunde angelegt.';
    },
  };
}

export function noticeState(notice: GruppenstundenException | null, today: string): string {
  if (!notice) return 'Kein Hinweis';
  if (notice.startDate > today) return 'Geplant';
  return notice.endDate < today ? 'Abgelaufen' : 'Aktiv';
}

function noticeActions(item: Gruppenstunde): Action[] {
  const notice = item.exception;
  const url = `${path}/${item.id}/hinweis`;
  const actions: Action[] = [
    {
      label: notice ? 'Hinweis bearbeiten' : 'Hinweis anlegen',
      confirm: `Den Hinweis für ${item.stufe} auf der Website veröffentlichen?`,
      fields: [
        {
          key: 'startDate',
          label: 'Beginn',
          initial: notice?.startDate,
          required: true,
          placeholder: 'JJJJ-MM-TT',
        },
        {
          key: 'endDate',
          label: 'Ende',
          initial: notice?.endDate,
          required: true,
          placeholder: 'JJJJ-MM-TT',
        },
        {
          key: 'message',
          label: 'Öffentlicher Hinweis',
          multiline: true,
          initial: notice?.message,
          required: true,
        },
        { key: 'location', label: 'Abweichender Treffpunkt', initial: notice?.location },
        { key: 'time', label: 'Abweichende Uhrzeit', initial: notice?.time },
      ],
      async run(values) {
        const exception: GruppenstundenException = {
          startDate: values.startDate?.trim() ?? '',
          endDate: values.endDate?.trim() ?? '',
          message: values.message?.trim() ?? '',
          location: values.location?.trim() ?? '',
          time: values.time?.trim() ?? '',
        };
        if (
          !isDay(exception.startDate) ||
          !isDay(exception.endDate) ||
          exception.endDate < exception.startDate
        ) {
          throw new Error(
            'Gib Anfang und Ende als gültiges Datum an. Das Ende darf nicht vor dem Beginn liegen.',
          );
        }
        if (!exception.message || exception.message.length > 500) {
          throw new Error('Gib einen Hinweis mit höchstens 500 Zeichen ein.');
        }
        await request(url, { method: 'PATCH', body: { exception, etag: item.etag } });
        return 'Hinweis veröffentlicht.';
      },
    },
  ];
  if (notice)
    actions.push({
      label: 'Hinweis entfernen',
      confirm: `Den öffentlichen Hinweis für ${item.stufe} entfernen?`,
      async run() {
        await request(url, { method: 'PATCH', body: { exception: null, etag: item.etag } });
        return 'Hinweis entfernt.';
      },
    });
  return actions;
}

async function groupDetail(id: string, noticeOnly: boolean): Promise<Section> {
  const data = await request<Gruppenstunden>(path);
  const item = data.items.find((row) => row.id === id);
  if (!item) return { rows: [], empty: 'Die Gruppenstunde wurde gelöscht.' };
  const notice = item.exception;
  const rows = details([
    ['Regulärer Termin', [item.weekday, item.time].filter(Boolean).join(' · ')],
    ['Treffpunkt', item.location],
    ['Alter', noticeOnly ? '' : item.ageRange],
    ['Team', noticeOnly ? '' : item.leitende.map(({ name }) => name).join(', ')],
    ['Beschreibung', noticeOnly ? '' : descriptionText(item.description)],
    ['Hinweis', notice?.message],
    ['Zeitraum', notice && `${dayLabel(notice.startDate)} bis ${dayLabel(notice.endDate)}`],
    ['Abweichende Uhrzeit', notice?.time],
    ['Abweichender Treffpunkt', notice?.location],
  ]);
  const actions = noticeActions(item);
  if (!noticeOnly) {
    actions.unshift(schedule(data, item));
    actions.push({
      label: 'Gruppenstunde löschen',
      confirm: `Die Gruppenstunde für ${item.stufe} samt Hinweis von der Website entfernen?`,
      async run() {
        await request(`${path}/${item.id}`, { method: 'DELETE', etag: item.etag });
        return 'Gruppenstunde gelöscht.';
      },
    });
  }
  return {
    title: item.stufe,
    description: noticeOnly ? noticeState(notice, berlinToday()) : undefined,
    rows,
    actions,
  };
}

export async function gruppenstunden(noticeOnly: boolean): Promise<Section> {
  const data = await request<Gruppenstunden>(path);
  const today = berlinToday();
  const stageOrder: string[] = Object.values(stufen);
  const order = (stage: string): number =>
    stageOrder.includes(stage) ? stageOrder.indexOf(stage) : stageOrder.length;
  const items = [...data.items].sort((a, b) => order(a.stufe) - order(b.stufe));
  const rows: Row[] = items.map((item) => ({
    title: item.stufe,
    subtitle: noticeOnly ? noticeState(item.exception, today) : `${item.weekday} · ${item.time}`,
    detail: noticeOnly ? item.exception?.message : item.location,
    open: () => groupDetail(item.id, noticeOnly),
  }));
  return {
    rows,
    actions: !noticeOnly && stageOptions(data).length ? [schedule(data)] : undefined,
    empty: 'Keine Gruppenstunden angelegt.',
  };
}
