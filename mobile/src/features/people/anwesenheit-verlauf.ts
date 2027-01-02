import type {
  AnwesenheitChild,
  AnwesenheitMeeting,
  AnwesenheitOverview,
  AnwesenheitStatus,
  AnwesenheitTermin,
  StufeSlug,
} from 'api/lib/anwesenheit-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { pdfAction } from '../pdf';
import { attendanceMonths, guestCount } from './anwesenheit-statistik';
import { dayLabel } from './presentation';

export const overviewPath = '/api/intern/anwesenheit';
export const writePath = '/api/intern/pflege/anwesenheit';

type Stufe = AnwesenheitOverview['stufen'][number];
type EditMeeting = (slug: StufeSlug, date: string) => Promise<Section>;

export function childName(child: AnwesenheitChild): string {
  return child.kind === 'unbekannt'
    ? 'Ehemaliges Mitglied'
    : `${child.firstName} ${child.lastName}`.trim() || 'Ohne Namen';
}

/** Canonical attendance state required by DELETE, matching the API's attendance snapshot. */
export function attendanceSnapshot(termin: AnwesenheitTermin): string {
  const byId = ([a]: string[], [b]: string[]): number => (a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([
    termin.children
      .filter((child) => child.status !== 'abwesend')
      .map((child) => [child.id, child.status])
      .sort(byId),
    termin.guests.map((guest) => [guest.id, guest.name]).sort(byId),
    termin.markedAbsent,
    termin.anonymized,
    termin.anonymizedExcused,
    termin.anonymizedGuests,
  ]);
}

export function deleteMeeting(termin: AnwesenheitTermin, path: string): Action[] {
  const etag = termin.etag;
  if (!termin.editable || !etag) return [];
  return [{
    label: 'Erfassten Termin löschen',
    confirm: 'Den erfassten Termin mit Anwesenheit, Gästen und Inhalt endgültig löschen?',
    async run() {
      await request(path, {
        method: 'DELETE',
        etag,
        body: { attendance: attendanceSnapshot(termin) },
      });
      return 'Termin gelöscht.';
    },
  }];
}

function meetingRow(slug: StufeSlug, meeting: AnwesenheitMeeting, edit: EditMeeting): Row {
  return {
    title: dayLabel(meeting.date),
    subtitle: meeting.cancelled
      ? 'Ausgefallen'
      : `${meeting.members} anwesend · ${meeting.excused} entschuldigt · ${guestCount(meeting.guests)}`,
    detail: meeting.notes || 'Kein Inhalt erfasst',
    open: () => loadHistoryEntry(slug, meeting.date, edit),
  };
}

async function loadHistoryEntry(slug: StufeSlug, date: string, edit: EditMeeting): Promise<Section> {
  const suffix = `${slug}/${date}`;
  const termin = await request<AnwesenheitTermin>(`${overviewPath}/${suffix}`);
  const names = (status: AnwesenheitStatus): string[] =>
    termin.children.filter((child) => child.status === status).map(childName);
  const attendance = (title: string, names: string[], anonymized: number): Row => ({
    title,
    subtitle: String(names.length + anonymized),
    detail: names.join('\n') || undefined,
  });
  const rows: Row[] = [{ title: 'Inhalt', detail: termin.notes || 'Kein Inhalt erfasst' }];
  if (!termin.cancelled) {
    rows.push(
      attendance('Anwesend', names('anwesend'), termin.anonymized),
      attendance('Entschuldigt', names('entschuldigt'), termin.anonymizedExcused),
      attendance('Gäste', termin.guests.map(({ name }) => name), termin.anonymizedGuests),
    );
  }
  if (termin.editable) rows.push({ title: 'Bearbeiten', open: () => edit(slug, date) });
  return {
    title: `${termin.stufe} · ${dayLabel(date)}`,
    description: termin.cancelled ? 'Ausgefallen' : undefined,
    reload: () => loadHistoryEntry(slug, date, edit),
    rows,
    actions: deleteMeeting(termin, `${writePath}/${suffix}`),
  };
}

export async function loadHistory(stufe: Stufe, edit: EditMeeting): Promise<Section> {
  const fresh = await request<AnwesenheitOverview>(overviewPath);
  const meetings = fresh.meetings
    .filter((meeting) => meeting.stufe === stufe.stufe)
    .sort((a, b) => b.date.localeCompare(a.date));
  const rows = meetings.map((meeting) => meetingRow(stufe.slug, meeting, edit));
  const statistics = attendanceMonths(meetings);
  if (meetings.length) rows.unshift({
    title: 'Zahlen pro Monat',
    async open() {
      return { title: 'Zahlen pro Monat', rows: statistics };
    },
  });
  return {
    title: `Verlauf & Statistik · ${stufe.stufe}`,
    empty: 'Noch keine Termine erfasst.',
    reload: () => loadHistory(stufe, edit),
    rows,
    actions: meetings.length ? [pdfAction(
      'Verlauf & Statistik als PDF',
      `Anwesenheit ${stufe.stufe}`,
      `Anwesenheit ${stufe.stufe} ${meetings.at(-1)?.date} bis ${meetings[0].date}`,
      [
        'Zahlen pro Monat',
        ...statistics.flatMap(({ title, subtitle, detail }) => [title, subtitle ?? '', detail ?? '', '']),
        'Gruppenstunden',
        ...meetings.flatMap((meeting) => [
          `${dayLabel(meeting.date)} · ${meeting.cancelled
            ? 'Ausgefallen'
            : `${meeting.members} ${meeting.members === 1 ? 'Kind' : 'Kinder'} · ${meeting.excused} entschuldigt · ${guestCount(meeting.guests)}`}`,
          meeting.notes || 'Kein Inhalt erfasst',
          '',
        ]),
      ],
    )] : undefined,
  };
}
