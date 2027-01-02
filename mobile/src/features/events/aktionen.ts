import type { AktionBeitraege, AktionBeitrag } from 'api/lib/beitraege-model';
import type { StaffAktion } from 'api/lib/aktionen-model';
import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import type { CampflowEvent } from '../../modules/generated/web/src/lib/types/aktionen';
import { request } from '../../connection/api';
import { ageAt, formatName, getPersonFields, personStatus } from '../../modules/generated/web/src/lib/campflowFields';
import type { Action, Row, Section } from '../model';
import { count, dayRange, join } from './labels';
import { planTrip } from './fahrten';
import { calendarEditor, calendarPath, descriptionText, removeCalendarEntry } from './aktionen-kalender';
import type { Calendar } from './aktionen-kalender';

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

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const feeStatuses: Record<AktionBeitrag['status'], string> = {
  paid: 'Bezahlt', partial: 'Teilweise bezahlt', unpaid: 'Nicht bezahlt', refund: 'Erstattung', cancelled: 'Storniert',
};

function participantRow(person: CampflowPerson, detail: CampflowDetail, own: ReadonlySet<string>): Row {
  const title = formatName(person) + (own.has(person.id) ? ' (ich)' : '');
  const groups = Array.isArray(person.group_names)
    ? person.group_names.filter((name): name is string => typeof name === 'string').join(', ')
    : '';
  const status = statuses[personStatus(person)];
  return {
    title,
    subtitle: join([status, groups]),
    open: async () => {
      const age = ageAt(person, detail.event.start_date);
      const fields = getPersonFields(person, detail.columns).filter(({ key }) => key !== 'name' && key !== 'age');
      return {
        title,
        description: join([status, age === null ? '' : `${age} Jahre zur Aktion`]),
        rows: fields.map(({ label, text }) => ({ title: label, detail: text })),
        actions: [{
          label: 'Beiträge ansehen',
          run: async () => {
            const { persons } = await request<AktionBeitraege>(`${path}/${encodeURIComponent(detail.event.id)}/beitraege`);
            return {
              title: 'Beiträge',
              rows: (persons[person.id] ?? []).map((fee) => ({
                title: euro.format((fee.status === 'cancelled' ? fee.amountCent : fee.dueCent) / 100),
                subtitle: feeStatuses[fee.status],
                detail: [fee.description, fee.reference].filter(Boolean).join('\n'),
              })),
              empty: 'Kein Beitrag in CampFlow',
            };
          },
        }],
      };
    },
  };
}

function eventActions(detail: CampflowDetail): Action[] {
  const { event, persons, columns } = detail;
  const id = encodeURIComponent(event.id);
  return [
    ...(!event.keineAktion ? [{
      label: 'Fahrten planen',
      run: async () => planTrip(event.title, persons, columns, event.id),
    }, {
      label: event.zuschussfaehig ? 'KJR-Zuschuss deaktivieren' : 'KJR-Zuschuss aktivieren',
      run: async () => {
        await request(`/api/intern/pflege/aktionen-zuschuss/${id}`, {
          method: 'PUT', body: { zuschussfaehig: !event.zuschussfaehig },
        });
        return 'Einordnung für den KJR-Zuschuss gespeichert.';
      },
    }] : []),
    {
      label: event.keineAktion ? 'Wieder als Aktion anzeigen' : 'Aus Aktionen ausblenden',
      confirm: event.keineAktion ? undefined : `„${event.title}“ aus Aktionen ausblenden?`,
      run: async () => {
        await request(`/api/intern/pflege/aktionen-art/${id}`, {
          method: 'PUT', body: { keineAktion: !event.keineAktion },
        });
        return 'Einordnung gespeichert.';
      },
    },
  ];
}

export async function eventDetail(id: string): Promise<Section> {
  const detail = await request<CampflowDetail>(`${path}/${encodeURIComponent(id)}`);
  const { event, persons } = detail;
  const own = new Set(detail.ich ?? []);
  return {
    title: event.title,
    description: join([
      eventSchedule(event),
      event.published ? 'Anmeldung offen' : 'Anmeldung geschlossen',
      event.archived ? 'Archiviert' : '',
      count(persons.filter((person) => personStatus(person) !== 'cancelled').length,
        'aktive Anmeldung', 'aktive Anmeldungen'),
    ]),
    rows: persons.map((person) => participantRow(person, detail, own)),
    actions: eventActions(detail),
    empty: 'Keine Anmeldungen',
  };
}

async function openCalendarEntry(id: string): Promise<Section> {
  const { items, stufen } = await request<Calendar>(calendarPath);
  const entry = items.find((item) => item.id === id);
  return entry ? calendarDetail(entry, stufen ?? []) : aktionen();
}

function calendarDetail(entry: StaffAktion, stages: string[]): Section {
  return {
    title: entry.title,
    description: dayRange(entry.start, entry.end),
    rows: [
      ...(entry.stufen?.length ? [{ title: 'Stufen', subtitle: entry.stufen.join(', ') }] : []),
      ...(entry.description ? [{ title: 'Beschreibung', detail: descriptionText(entry.description) }] : []),
      ...(entry.meetingPoint ? [{ title: 'Treffpunkt', subtitle: entry.meetingPoint }] : []),
      ...(entry.packingList?.length
        ? [{ title: 'Packliste', detail: entry.packingList.join('\n') }]
        : []),
    ],
    empty: 'Keine weiteren Angaben',
    actions: [
      ...(entry.campflowId ? [{ label: 'Anmeldungen ansehen', run: () => eventDetail(entry.campflowId!) }] : []),
      ...(stages.length ? [calendarEditor(stages, entry), removeCalendarEntry(entry)] : []),
    ],
  };
}

export async function aktionen(): Promise<Section> {
  const [campflow, calendar] = await Promise.allSettled([
    request<CampflowEvent[]>(path),
    request<Calendar>(calendarPath),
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
        open: () => openCalendarEntry(entry.id),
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
    actions: [
      ...(calendar.status === 'fulfilled' && calendar.value.stufen?.length ? [calendarEditor(calendar.value.stufen)] : []),
      ...(events.some(({ keineAktion }) => keineAktion) ? [{
        label: 'Bestellungen und Sonstiges',
        run: async () => ({
          title: 'Bestellungen und Sonstiges',
          rows: (await request<CampflowEvent[]>(path)).filter(({ keineAktion }) => keineAktion)
            .map((event) => ({ title: event.title, subtitle: eventSchedule(event), open: () => eventDetail(event.id) })),
          empty: 'Keine Einträge',
        }),
      }] : []),
    ],
    empty: unavailable ? '' : 'Keine Aktionen',
  };
}

export async function fahrten(): Promise<Section> {
  const events = await request<CampflowEvent[]>(path);
  return {
    rows: events.filter((event) => !event.keineAktion && !event.archived)
      .sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))
      .map((event) => {
        let view: Section | undefined;
        return {
          title: event.title,
          subtitle: eventSchedule(event),
          open: async () => {
            if (view?.reload) return view.reload();
            const detail = await request<CampflowDetail>(`${path}/${encodeURIComponent(event.id)}`);
            view = planTrip(detail.event.title, detail.persons, detail.columns, detail.event.id);
            return view;
          },
        };
      }),
    empty: 'Keine Aktionen für die Fahrtenplanung',
  };
}
