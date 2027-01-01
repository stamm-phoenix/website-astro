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
import { attendanceMonths } from './anwesenheit-statistik';
import { activeChildrenInOtherGroups } from './mitglieder';
import { berlinToday, dayLabel, isDay } from './presentation';

const overviewPath = '/api/intern/anwesenheit';
const writePath = '/api/intern/pflege/anwesenheit';
const weekdayNames = [
  'sonntags',
  'montags',
  'dienstags',
  'mittwochs',
  'donnerstags',
  'freitags',
  'samstags',
];
const statuses: Record<AnwesenheitStatus, string> = {
  anwesend: 'Anwesend',
  entschuldigt: 'Entschuldigt',
  abwesend: 'Abwesend',
};
type Stufe = AnwesenheitOverview['stufen'][number];

export function suggestedDate(weekday: string, today: string): string {
  const target = weekdayNames.indexOf(weekday.trim().toLowerCase());
  if (target < 0) return today;
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() - target + 7) % 7));
  return date.toISOString().slice(0, 10);
}

function childRow(child: AnwesenheitChild, termin: AnwesenheitTermin, path: string): Row {
  const title =
    child.kind === 'unbekannt'
      ? 'Ehemaliges Mitglied'
      : `${child.firstName} ${child.lastName}`.trim() || 'Ohne Namen';
  const subtitle = [statuses[child.status], child.kind === 'besuch' && 'Aus einer anderen Stufe']
    .filter(Boolean)
    .join(' · ');
  const row: Row = { title, subtitle };
  if (!termin.editable || termin.cancelled) return row;
  const itemPath = `${path}/kinder/${encodeURIComponent(child.id)}`;
  if (child.kind === 'unbekannt') {
    row.actions = [
      {
        label: 'Eintrag entfernen',
        confirm: 'Den Eintrag für das ehemalige Mitglied entfernen?',
        async run() {
          await request(itemPath, { method: 'DELETE' });
          return 'Eintrag entfernt.';
        },
      },
    ];
    return row;
  }
  row.actions = [
    {
      label: 'Anwesenheit ändern',
      fields: [
        {
          key: 'status',
          label: title,
          required: true,
          initial: child.status === 'abwesend' ? undefined : child.status,
          choices: Object.entries(statuses).map(([value, label]) => ({ value, label })),
        },
      ],
      async run({ status }) {
        if (status === 'abwesend') await request(itemPath, { method: 'DELETE' });
        else if (status === 'anwesend' || status === 'entschuldigt') {
          await request(itemPath, { method: 'PUT', body: { status } });
        } else throw new Error('Wähle die Anwesenheit aus.');
        return `${title} · ${statuses[status]}`;
      },
    },
  ];
  return row;
}

export function cancellationEntries(termin: AnwesenheitTermin): number {
  return (
    termin.children.filter((child) => child.status !== 'abwesend').length +
    termin.guests.length +
    termin.anonymized +
    termin.anonymizedExcused +
    termin.anonymizedGuests
  );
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

function visitorAction(termin: AnwesenheitTermin, readPath: string, path: string): Action {
  return {
    label: 'Kind aus anderer Stufe suchen',
    fields: [{ key: 'query', label: 'Name', required: true }],
    async run({ query }) {
      if (!query?.trim()) throw new Error('Gib einen Namen ein.');
      const open = async (current: AnwesenheitTermin): Promise<Section> => {
        if (current.cancelled || !current.editable)
          return { rows: [], empty: 'Der Termin kann nicht bearbeitet werden.' };
        const children = await activeChildrenInOtherGroups(
          current.stufe,
          berlinToday(),
          new Set(current.children.map((child) => child.id)),
          query,
        );
        return {
          title: 'Kinder aus anderen Stufen',
          async reload() {
            return open(await request<AnwesenheitTermin>(readPath));
          },
          empty: 'Keine passenden Kinder gefunden.',
          rows: children.map((child) => ({
            title: child.name,
            subtitle: child.stages.join(' · '),
            actions: [
              {
                label: 'Anwesenheit erfassen',
                fields: [
                  {
                    key: 'status',
                    label: child.name,
                    required: true,
                    choices: [
                      { value: 'anwesend', label: 'Anwesend' },
                      { value: 'entschuldigt', label: 'Entschuldigt' },
                    ],
                  },
                ],
                async run({ status }) {
                  if (status !== 'anwesend' && status !== 'entschuldigt')
                    throw new Error('Wähle die Anwesenheit aus.');
                  await request(`${path}/kinder/${encodeURIComponent(child.id)}`, {
                    method: 'PUT',
                    body: { status },
                  });
                  return `${child.name} · ${statuses[status]}`;
                },
              },
            ],
          })),
        };
      };
      return open(termin);
    },
  };
}

function terminActions(termin: AnwesenheitTermin, path: string): Action[] {
  if (!termin.editable) return [];

  const entries = cancellationEntries(termin);
  const actions: Action[] = [
    {
      label: 'Inhalt bearbeiten',
      fields: [
        {
          key: 'notes',
          label: 'Inhalt (ohne Namen von Kindern)',
          multiline: true,
          initial: termin.notes,
        },
      ],
      async run({ notes }) {
        await request(path, {
          method: 'PUT',
          body: { notes: notes?.trim() ?? '', etag: termin.etag },
        });
        return 'Inhalt gespeichert.';
      },
    },
    {
      label: termin.cancelled ? 'Ausfall zurücknehmen' : 'Als ausgefallen markieren',
      confirm: termin.cancelled
        ? 'Den Ausfall zurücknehmen?'
        : entries > 0 || termin.markedAbsent
          ? 'Die Gruppenstunde als ausgefallen markieren? Die Anwesenheits- und Gästeliste wird gelöscht.'
          : 'Die Gruppenstunde als ausgefallen markieren?',
      async run() {
        await request(`${path}/ausgefallen`, {
          method: 'PUT',
          body: { cancelled: !termin.cancelled, etag: termin.etag, entries },
        });
        return termin.cancelled
          ? 'Ausfall zurückgenommen.'
          : 'Gruppenstunde als ausgefallen markiert.';
      },
    },
  ];

  if (!termin.cancelled)
    actions.unshift({
      label: 'Gast eintragen',
      fields: [{ key: 'name', label: 'Name des Gastes', required: true }],
      async run({ name }) {
        const guest = name?.trim() ?? '';
        if (!guest || guest.length > 100)
          throw new Error('Gib einen Gastnamen mit höchstens 100 Zeichen ein.');
        await request(`${path}/gaeste`, { method: 'POST', body: { name: guest } });
        return 'Gast eingetragen.';
      },
    });

  const etag = termin.etag;
  if (etag)
    actions.push({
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
    });

  return actions;
}

async function loadTermin(slug: StufeSlug, date: string): Promise<Section> {
  const suffix = `${slug}/${date}`;
  const readPath = `${overviewPath}/${suffix}`;
  const termin = await request<AnwesenheitTermin>(readPath);
  const path = `${writePath}/${suffix}`;
  const rows: Row[] = [];
  if (termin.notes) rows.push({ title: 'Inhalt', detail: termin.notes });
  if (!termin.cancelled) {
    rows.push(...termin.children.map((child) => childRow(child, termin, path)));
    for (const guest of termin.guests) {
      rows.push({
        title: guest.name,
        subtitle: 'Gast',
        actions: termin.editable
          ? [
              {
                label: 'Gast entfernen',
                confirm: `${guest.name} aus der Gästeliste entfernen?`,
                async run() {
                  await request(`${path}/gaeste/${encodeURIComponent(guest.id)}`, {
                    method: 'DELETE',
                  });
                  return 'Gast entfernt.';
                },
              },
            ]
          : undefined,
      });
    }
  }
  if (!termin.editable && !termin.cancelled) {
    rows.push(
      { title: 'Anwesend', detail: String(termin.anonymized) },
      { title: 'Entschuldigt', detail: String(termin.anonymizedExcused) },
      { title: 'Gäste', detail: String(termin.anonymizedGuests) },
    );
  }
  const reload = (): Promise<Section> => loadTermin(slug, date);
  const actions = terminActions(termin, path);
  if (termin.editable && !termin.cancelled)
    actions.splice(1, 0, visitorAction(termin, readPath, path));
  return {
    reload,
    title: `${termin.stufe} · ${dayLabel(date)}`,
    description: termin.cancelled
      ? 'Ausgefallen'
      : termin.editable
        ? 'Wird sofort gespeichert.'
        : 'Anonymisierter Termin',
    rows,
    actions,
    empty: 'Keine Einträge.',
  };
}

function meetingRow(slug: StufeSlug, meeting: AnwesenheitMeeting): Row {
  return {
    title: dayLabel(meeting.date),
    subtitle: meeting.cancelled
      ? 'Ausgefallen'
      : `${meeting.members} anwesend · ${meeting.excused} entschuldigt · ${meeting.guests} Gäste`,
    detail: meeting.notes || undefined,
    open: () => loadTermin(slug, meeting.date),
  };
}

async function loadStufe(stufe: Stufe): Promise<Section> {
  const overview = await request<AnwesenheitOverview>(overviewPath);
  const date = suggestedDate(stufe.weekday, overview.today);
  const meetings = overview.meetings
    .filter((meeting) => meeting.stufe === stufe.stufe)
    .sort((a, b) => b.date.localeCompare(a.date));
  return {
    title: stufe.stufe,
    actions: [
      {
        label: 'Datum wählen',
        fields: [
          { key: 'date', label: 'Datum', initial: date, required: true, placeholder: 'JJJJ-MM-TT' },
        ],
        async run(values) {
          const chosen = values.date?.trim() ?? '';
          if (!isDay(chosen) || chosen > overview.today)
            throw new Error('Gib ein gültiges Datum bis heute ein (JJJJ-MM-TT).');
          return loadTermin(stufe.slug, chosen);
        },
      },
    ],
    rows: [
      {
        title: dayLabel(date),
        subtitle: 'Anwesenheit erfassen',
        open: () => loadTermin(stufe.slug, date),
      },
      {
        title: 'Monatsstatistik',
        async open() {
          const fresh = await request<AnwesenheitOverview>(overviewPath);
          return {
            title: `Monatsstatistik · ${stufe.stufe}`,
            empty: 'In den letzten zwölf Monaten wurden keine Termine erfasst.',
            rows: attendanceMonths(
              fresh.meetings.filter((meeting) => meeting.stufe === stufe.stufe),
              fresh.today,
            ),
          };
        },
      },
      {
        title: 'Verlauf',
        subtitle: `${meetings.length} erfasste Termine`,
        async open() {
          const fresh = await request<AnwesenheitOverview>(overviewPath);
          return {
            title: `Verlauf · ${stufe.stufe}`,
            empty: 'Noch keine Termine erfasst.',
            rows: fresh.meetings
              .filter((meeting) => meeting.stufe === stufe.stufe)
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((meeting) => meetingRow(stufe.slug, meeting)),
          };
        },
      },
    ],
  };
}

export async function anwesenheit(): Promise<Section> {
  const overview = await request<AnwesenheitOverview>(overviewPath);
  const stufen = [...overview.stufen].sort(
    (a, b) =>
      Number(overview.ownStufen.includes(b.stufe)) - Number(overview.ownStufen.includes(a.stufe)),
  );
  return {
    rows: stufen.map((stufe) => ({
      title: stufe.stufe,
      subtitle: [stufe.weekday, stufe.time].filter(Boolean).join(' · '),
      open: () => loadStufe(stufe),
    })),
    empty: 'Keine Stufen gefunden.',
  };
}
