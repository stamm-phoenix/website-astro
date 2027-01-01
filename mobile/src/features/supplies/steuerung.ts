import type { EssenPlanungUebersicht, EssenSteuerungView } from 'api/lib/essen-validation';
import { describeAudit } from '../../modules/generated/web/src/lib/essensplanungSteuerung';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { dateTime, day, period, whole, yesNo } from './fields';

export const steuerungPath = '/api/intern/essensplanung/steuerung';
export const essenPflege = '/api/intern/pflege/essensplanung';

function editSettings(view: EssenSteuerungView): Action {
  const { einstellungen } = view;
  return {
    label: 'Einstellungen bearbeiten',
    fields: [
      {
        key: 'anlegenExtern',
        label: 'Externe dürfen Planungen anlegen',
        initial: einstellungen.anlegenExtern ? 'yes' : 'no',
        choices: yesNo,
      },
      {
        key: 'whitelist',
        label: 'Erlaubte E-Mail-Adressen oder Domains',
        initial: einstellungen.whitelist.join('\n'),
        multiline: true,
        placeholder: 'Leer lassen, um alle zuzulassen',
      },
      {
        key: 'aufbewahrung',
        label: 'Aufbewahrung in Monaten',
        initial: String(einstellungen.aufbewahrungMonate),
        required: true,
      },
      {
        key: 'wartung',
        label: 'Wartungsmodus',
        initial: einstellungen.wartung ? 'yes' : 'no',
        choices: yesNo,
      },
    ],
    confirm: 'Einstellungen für alle Essensplanungen speichern?',
    async run(values) {
      await request(`${essenPflege}/einstellungen`, {
        method: 'PUT',
        body: {
          etag: view.etag,
          einstellungen: {
            ...einstellungen,
            anlegenExtern: values.anlegenExtern === 'yes',
            whitelist: (values.whitelist ?? '')
              .split(/[\n,;]+/)
              .map((value) => value.trim())
              .filter(Boolean),
            aufbewahrungMonate: whole(values.aufbewahrung, 1, 120, 'Aufbewahrung'),
            wartung: values.wartung === 'yes',
          },
        },
      });
      return 'Einstellungen gespeichert.';
    },
  };
}

async function settingsSection(): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const settings = view.einstellungen;
  return {
    title: 'Einstellungen',
    rows: [
      {
        title: 'Planungen durch Externe',
        subtitle: settings.anlegenExtern ? 'Erlaubt' : 'Gesperrt',
      },
      {
        title: 'Erlaubte E-Mail-Adressen oder Domains',
        subtitle: !settings.anlegenExtern
          ? 'Externe gesperrt'
          : settings.whitelist.join(', ') || 'Alle erlaubt',
      },
      { title: 'Aufbewahrung', subtitle: `${settings.aufbewahrungMonate} Monate` },
      {
        title: 'Wartungsmodus',
        subtitle: settings.wartung ? 'Änderungen an Planungen gesperrt' : 'Aus',
      },
      {
        title: 'Vorlage für Gruppen',
        subtitle: settings.vorlageGruppen
          .map(({ name, faktor }) => `${name} (× ${faktor.toLocaleString('de-DE')})`)
          .join(' · '),
      },
      { title: 'Vorlage für Mahlzeiten', subtitle: settings.vorlageMahlzeiten.join(' · ') },
    ],
    actions: [editSettings(view)],
  };
}

export function managedPlanSection(plan: EssenPlanungUebersicht): Section {
  return {
    title: plan.name,
    description: period(plan.ersterTag, plan.letzterTag),
    rows: [
      {
        title: 'Besitzer*innen',
        subtitle: plan.besitzer.map(({ name }) => name).join(', ') || 'Keine',
      },
      { title: 'Mitglieder', subtitle: String(plan.mitglieder) },
      { title: 'Letzte Änderung', subtitle: dateTime(plan.geaendertAm) },
      {
        title: 'Wird gelöscht am',
        subtitle: plan.loeschtAm ? day(plan.loeschtAm) : 'Kein Datum festgelegt',
      },
    ],
  };
}

async function planList(): Promise<Section> {
  const { planungen } = await request<EssenSteuerungView>(steuerungPath);
  return {
    title: 'Alle Planungen',
    empty: 'Es gibt noch keine Planungen.',
    rows: planungen.map((plan) => ({
      title: plan.name,
      subtitle: period(plan.ersterTag, plan.letzterTag),
      open: async () => managedPlanSection(plan),
    })),
  };
}

async function audit(): Promise<Section> {
  const { log } = await request<EssenSteuerungView>(steuerungPath);
  return {
    title: 'Protokoll',
    empty: 'Noch keine Änderungen.',
    rows: log.map((entry) => ({
      title: describeAudit(entry),
      subtitle: `${dateTime(entry.at)} · ${entry.actor}`,
    })),
  };
}

export async function essensplanungSteuerung(): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  return {
    rows: [
      {
        title: 'Einstellungen',
        subtitle: view.einstellungen.wartung ? 'Wartungsmodus aktiv' : undefined,
        open: settingsSection,
      },
      { title: 'Alle Planungen', detail: String(view.planungen.length), open: planList },
      { title: 'Protokoll', open: audit },
    ],
  };
}
