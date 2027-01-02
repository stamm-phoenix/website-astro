import type { CleanupScope, CleanupStatus } from 'api/lib/nikolaus-cleanup';
import type { NikolausDayConfig, NikolausSettings } from 'api/lib/nikolaus-config';
import type { AuditLogEntry, StoredNikolausSettings } from 'api/lib/nikolaus-settings';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { count, day, join, timestamp } from './labels';
import { detailRow, nikolausRoot } from './nikolaus-bookings';

interface Steuerung extends StoredNikolausSettings {
  cleanup: CleanupStatus;
  log: AuditLogEntry[];
  confirmations: Record<CleanupScope, string>;
}

type Switch = 'publicActive' | 'staffActive' | 'maintenance';

const switches: Record<Switch, { label: string; caution: string }> = {
  publicActive: {
    label: 'Online-Anmeldung',
    caution: 'Das ändert, ob Familien online buchen und umbuchen können.',
  },
  staffActive: {
    label: 'Nikolausverwaltung',
    caution: 'Das ändert den Zugriff auf Anmeldungen, Dispo, Fahrt und Helfende.',
  },
  maintenance: {
    label: 'Wartungsmodus',
    caution: 'Bei aktivem Wartungsmodus sind Schreibzugriffe außerhalb der Steuerung gesperrt.',
  },
};

async function saveSettings(view: Steuerung, settings: NikolausSettings): Promise<string> {
  await request('/api/intern/pflege/nikolaus-steuerung', {
    method: 'PUT',
    body: { settings, etag: view.etag },
  });
  return 'Steuerung gespeichert.';
}

function switchRow(view: Steuerung, field: Switch): Row {
  const { label, caution } = switches[field];
  const active = view.settings[field];
  return {
    title: label,
    subtitle: active ? 'Aktiv' : 'Inaktiv',
    actions: [{
      label: active ? `${label} deaktivieren` : `${label} aktivieren`,
      confirm: `${label} ${active ? 'deaktivieren' : 'aktivieren'}? ${caution}`,
      run: () => saveSettings(view, { ...view.settings, [field]: !active }),
    }],
  };
}

function changeDeadlines(view: Steuerung): Action {
  const { pendingHoldMinutes, changeDeadlineHours } = view.settings;
  return {
    label: 'Fristen bearbeiten',
    fields: [
      { key: 'hold', label: 'Reservierung in Minuten', initial: String(pendingHoldMinutes), required: true },
      { key: 'deadline', label: 'Änderungsfrist in Stunden', initial: String(changeDeadlineHours), required: true },
    ],
    confirm: 'Die Fristen für Buchungen der Familien ändern?',
    run: ({ hold, deadline }) => {
      const minutes = Number(hold);
      const hours = Number(deadline);
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440 ||
          !/^\d+$/.test(deadline?.trim() ?? '') || !Number.isInteger(hours) || hours > 336) {
        throw new Error('Reservierung: 5 bis 1.440 Minuten. Änderungsfrist: 0 bis 336 Stunden.');
      }
      return saveSettings(view, { ...view.settings, pendingHoldMinutes: minutes, changeDeadlineHours: hours });
    },
  };
}

function editDay(view: Steuerung, current?: NikolausDayConfig): Action {
  return {
    label: current ? 'Besuchstag bearbeiten' : 'Besuchstag hinzufügen',
    fields: [
      { key: 'date', label: 'Datum', initial: current?.date, placeholder: 'JJJJ-MM-TT', required: true },
      { key: 'start', label: 'Beginn', initial: current?.start, placeholder: 'HH:MM', required: true },
      { key: 'end', label: 'Ende', initial: current?.end, placeholder: 'HH:MM', required: true },
      { key: 'teams', label: 'Teams', initial: current && String(current.teams), required: true,
        choices: [1, 2, 3, 4].map((number) => ({ value: String(number), label: String(number) })) },
    ],
    run: ({ date, start, end, teams }) => {
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        throw new Error('Gib ein gültiges Datum ein.');
      }
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!time.test(start) || !time.test(end)) throw new Error('Gib Beginn und Ende als HH:MM ein.');
      const [fromHours, fromMinutes] = start.split(':').map(Number);
      const [toHours, toMinutes] = end.split(':').map(Number);
      const duration = (toHours - fromHours) * 60 + toMinutes - fromMinutes;
      if (duration < 30 || duration % 30) throw new Error('Die Besuchszeit muss in Termine zu 30 Minuten aufgehen.');
      const days = view.settings.days.filter((item) => item.date !== current?.date);
      if (days.some((item) => item.date === date)) throw new Error('Dieser Tag ist schon eingetragen.');
      return saveSettings(view, { ...view.settings, days: [...days, { date, start, end, teams: Number(teams) }] });
    },
  };
}

function daysSection(view: Steuerung): Section {
  return {
    title: 'Besuchstage',
    reload: async () => daysSection(await request<Steuerung>(`${nikolausRoot}/steuerung`)),
    rows: view.settings.days.map((item) => ({
      title: day(item.date),
      subtitle: join([`${item.start} – ${item.end} Uhr`, count(item.teams, 'Team', 'Teams')]),
      actions: [editDay(view, item), {
        label: 'Besuchstag entfernen',
        confirm: `Besuchstag am ${day(item.date)} aus der Steuerung entfernen?`,
        run: () => saveSettings(view, {
          ...view.settings, days: view.settings.days.filter(({ date }) => date !== item.date),
        }),
      }],
    })),
    actions: view.settings.days.length < 10 ? [editDay(view)] : undefined,
    empty: 'Keine Besuchstage eingerichtet',
  };
}

function contactAction(view: Steuerung): Action {
  return {
    label: 'Kontakt bearbeiten',
    fields: [
      { key: 'name', label: 'Name', initial: view.settings.dayContact?.name },
      { key: 'phone', label: 'Telefon', initial: view.settings.dayContact?.phone },
    ],
    run: (values) => {
      const name = values.name?.trim() ?? '';
      const phone = values.phone?.trim() ?? '';
      if (Boolean(name) !== Boolean(phone)) throw new Error('Gib Name und Telefonnummer ein oder lass beide Felder leer.');
      return saveSettings(view, { ...view.settings, dayContact: name ? { name, phone } : null });
    },
  };
}

function cleanupAction(view: Steuerung, scope: CleanupScope): Action {
  const title = scope === 'bookings' ? 'Anmeldungen und Dispo' : 'Helfende und Einteilung';
  const phrase = view.confirmations[scope];
  return {
    label: `${title} löschen`,
    confirm: `${title} endgültig löschen?${view.cleanup.due ? '' : ' Die Löschfrist ist noch nicht erreicht.'}`,
    fields: [{ key: 'confirmation', label: `Zur Bestätigung „${phrase}“ eintippen`, required: true }],
    run: async ({ confirmation }) => {
      if (confirmation?.trim() !== phrase) throw new Error('Die Bestätigung stimmt nicht überein.');
      await request('/api/intern/pflege/nikolaus-steuerung/loeschen', {
        method: 'POST', body: { scope, confirmation: phrase },
      });
      return `${title} gelöscht.`;
    },
  };
}

const logActions: Record<string, string> = {
  settings: 'Einstellungen geändert',
  'delete-bookings': 'Anmeldungen gelöscht',
  'delete-helpers': 'Helfendendaten gelöscht',
  'geocoding-release': 'Sperre der Adresssuche gelöst',
};

export async function nikolausSteuerung(): Promise<Section> {
  const view = await request<Steuerung>(`${nikolausRoot}/steuerung`);
  const { settings, cleanup } = view;
  return {
    rows: [
      switchRow(view, 'publicActive'),
      switchRow(view, 'staffActive'),
      switchRow(view, 'maintenance'),
      {
        title: 'Fristen für Familien',
        detail: [
          `Reservierung · ${settings.pendingHoldMinutes} Min.`,
          `Änderungsfrist vor dem Besuch · ${settings.changeDeadlineHours} Std.`,
        ].join('\n'),
        actions: [changeDeadlines(view)],
      },
      {
        title: 'Besuchstage',
        subtitle: count(settings.days.length, 'Besuchstag', 'Besuchstage'),
        open: async () => daysSection(view),
      },
      ...detailRow('Startpunkt', settings.area.base.name),
      {
        title: 'Kontakt am Besuchstag',
        detail: join([settings.dayContact?.name, settings.dayContact?.phone]),
        actions: [contactAction(view)],
      },
      {
        title: 'Löschfrist',
        subtitle: cleanup.deleteBy ? `Bis ${day(cleanup.deleteBy)}${cleanup.due ? ' · fällig' : ''}` : 'Keine Frist',
        detail: join([
          count(cleanup.bookings, 'Anmeldung', 'Anmeldungen'),
          count(cleanup.helpers, 'helfende Person', 'helfende Personen'),
        ]),
        actions: [
          ...(view.confirmations?.bookings && cleanup.bookings + cleanup.dispoVisits > 0
            ? [cleanupAction(view, 'bookings')] : []),
          ...(view.confirmations?.helpers && cleanup.helpers + cleanup.assignments > 0
            ? [cleanupAction(view, 'helpers')] : []),
        ],
      },
      {
        title: 'Protokoll',
        open: async () => ({
          title: 'Protokoll',
          rows: view.log.map((entry) => ({
            title: logActions[entry.action] ?? 'Steuerung aktualisiert',
            subtitle: join([timestamp(entry.at), entry.actor]),
          })),
          empty: 'Keine Änderungen protokolliert',
        }),
      },
    ],
  };
}
