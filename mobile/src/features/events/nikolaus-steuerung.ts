import type { CleanupStatus } from 'api/lib/nikolaus-cleanup';
import type { NikolausSettings } from 'api/lib/nikolaus-config';
import type { AuditLogEntry, StoredNikolausSettings } from 'api/lib/nikolaus-settings';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { count, day, join, timestamp } from './labels';
import { detailRow, nikolausRoot } from './nikolaus-bookings';

interface Steuerung extends StoredNikolausSettings {
  cleanup: CleanupStatus;
  log: AuditLogEntry[];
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
        open: async () => ({
          title: 'Besuchstage',
          rows: settings.days.map((item) => ({
            title: day(item.date),
            subtitle: join([`${item.start} – ${item.end} Uhr`, count(item.teams, 'Team', 'Teams')]),
          })),
          empty: 'Keine Besuchstage eingerichtet',
        }),
      },
      ...detailRow('Startpunkt', settings.area.base.name),
      ...detailRow('Kontakt am Besuchstag', join([settings.dayContact?.name, settings.dayContact?.phone])),
      {
        title: 'Löschfrist',
        subtitle: cleanup.deleteBy ? `Bis ${day(cleanup.deleteBy)}${cleanup.due ? ' · fällig' : ''}` : 'Keine Frist',
        detail: join([
          count(cleanup.bookings, 'Anmeldung', 'Anmeldungen'),
          count(cleanup.helpers, 'helfende Person', 'helfende Personen'),
        ]),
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
