import type { StaffAktion } from 'api/lib/aktionen-model';
import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import type { CampflowEvent } from '../../modules/generated/web/src/lib/types/aktionen';
import { request } from '../../connection/api';
import { formatName, personStatus } from '../../modules/generated/web/src/lib/campflowFields';
import type { Row, Section } from '../model';
import { count, dayRange, join } from './labels';
import { planTrip } from './fahrten';

const path = '/api/intern/aktionen';

interface CampflowDetail {
  event: CampflowEvent;
  columns: CampflowColumn[];
  persons: CampflowPerson[];
  ich?: string[] | null;
}

const statuses = {
  registered: 'Angemeldet',
  confirmed: 'Bestätigt',
  cancelled: 'Abgesagt',
};

function eventSchedule(event: CampflowEvent): string {
  return dayRange(event.start_date, event.end_date) || 'Termin offen';
}

function participantRow(person: CampflowPerson, own: ReadonlySet<string>): Row {
  const groups = Array.isArray(person.group_names)
    ? person.group_names.filter((name): name is string => typeof name === 'string').join(', ')
    : '';
  return {
    title: formatName(person) + (own.has(person.id) ? ' (ich)' : ''),
    subtitle: join([statuses[personStatus(person)], groups]),
  };
}

async function eventDetail(id: string): Promise<Section> {
  const event = await request<CampflowDetail>(`${path}/${encodeURIComponent(id)}`);
  const own = new Set(event.ich ?? []);
  return {
    title: event.event.title,
    description: join([
      eventSchedule(event.event),
      count(event.persons.filter((person) => personStatus(person) !== 'cancelled').length,
        'aktive Anmeldung', 'aktive Anmeldungen'),
    ]),
    rows: event.persons.map((person) => participantRow(person, own)),
    empty: 'Keine Anmeldungen',
  };
}

function calendarDetail(entry: StaffAktion): Section {
  return {
    title: entry.title,
    description: dayRange(entry.start, entry.end),
    rows: [
      ...(entry.stufen.length ? [{ title: 'Stufen', subtitle: entry.stufen.join(', ') }] : []),
      ...(entry.meetingPoint ? [{ title: 'Treffpunkt', subtitle: entry.meetingPoint }] : []),
      ...(entry.packingList?.length
        ? [{ title: 'Packliste', detail: entry.packingList.join('\n') }]
        : []),
    ],
    empty: 'Keine weiteren Angaben',
    actions: entry.campflowId
      ? [{ label: 'Anmeldungen ansehen', run: () => eventDetail(entry.campflowId!) }]
      : undefined,
  };
}

export async function aktionen(): Promise<Section> {
  const [campflow, calendar] = await Promise.allSettled([
    request<CampflowEvent[]>(path),
    request<{ items: StaffAktion[] }>('/api/intern/pflege/aktionen'),
  ]);
  if (campflow.status === 'rejected' && calendar.status === 'rejected') throw calendar.reason;
  const events = campflow.status === 'fulfilled' ? campflow.value : [];
  const items = calendar.status === 'fulfilled' ? calendar.value.items : [];
  const linked = new Set(items.map((entry) => entry.campflowId));
  const rows = [
    ...items.map((entry) => ({
      start: entry.start,
      row: {
        title: entry.title,
        subtitle: dayRange(entry.start, entry.end),
        open: async () => calendarDetail(entry),
      },
    })),
    ...events.filter((event) => !linked.has(event.id) && !event.keineAktion).map((event) => ({
      start: event.start_date ?? '',
      row: {
        title: event.title,
        subtitle: join([eventSchedule(event), event.archived ? 'Archiviert' : 'CampFlow']),
        open: () => eventDetail(event.id),
      },
    })),
  ].sort((a, b) => b.start.localeCompare(a.start));
  const unavailable = campflow.status === 'rejected' ? 'CampFlow' : calendar.status === 'rejected' ? 'dem Kalender' : null;
  return {
    description: unavailable ? `Termine aus ${unavailable} konnten nicht geladen werden. Tippe auf „Aktualisieren“, um es erneut zu versuchen.` : undefined,
    rows: rows.map(({ row }) => row),
    empty: unavailable ? '' : 'Keine Aktionen',
  };
}

export async function fahrten(): Promise<Section> {
  const events = await request<CampflowEvent[]>(path);
  return {
    rows: events.filter((event) => !event.keineAktion && !event.archived)
      .sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))
      .map((event) => ({
        title: event.title,
        subtitle: eventSchedule(event),
        open: async () => {
          const detail = await request<CampflowDetail>(`${path}/${encodeURIComponent(event.id)}`);
          return planTrip(detail.event.title, detail.persons, detail.columns);
        },
      })),
    empty: 'Keine Aktionen für die Fahrtenplanung',
  };
}
