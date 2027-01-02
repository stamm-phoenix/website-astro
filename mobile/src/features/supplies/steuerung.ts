import type { EssenEinstellungen, EssenPlanungUebersicht, EssenSteuerungView } from 'api/lib/essen-validation';
import { describeAudit } from '../../modules/generated/web/src/lib/essensplanungSteuerung';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { dateTime, day, period, stringValue, whole, yesNo } from './fields';

export const steuerungPath = '/api/intern/essensplanung/steuerung';
export const essenPflege = '/api/intern/pflege/essensplanung';

export function planningTemplates(values: Record<string, string>): Pick<EssenEinstellungen, 'vorlageGruppen' | 'vorlageMahlzeiten'> {
  const lines = (text: string | undefined): string[] => (text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const vorlageGruppen = lines(values.vorlageGruppen).map((line) => {
    const parts = /^(.*)\|\s*(\d+(?:[.,]\d{1,2})?)$/.exec(line);
    if (!parts) throw new Error('Eine Gruppe pro Zeile im Format Name | Faktor eintragen.');
    const faktor = Number(parts[2].replace(',', '.'));
    if (faktor < 0.01 || faktor > 5) throw new Error('Gruppenfaktor: Bitte 0,01 bis 5 eingeben.');
    return { name: stringValue(parts[1], 50, 'Gruppenname', true), faktor };
  });
  const vorlageMahlzeiten = lines(values.vorlageMahlzeiten).map((name) => stringValue(name, 50, 'Mahlzeit', true));
  for (const [label, names] of [['Gruppen', vorlageGruppen.map(({ name }) => name)], ['Mahlzeiten', vorlageMahlzeiten]] as const) {
    if (!names.length || names.length > 20) throw new Error(`${label}: Bitte 1 bis 20 Zeilen eintragen.`);
    if (new Set(names.map((name) => name.toLocaleLowerCase('de'))).size !== names.length) {
      throw new Error(`${label}: Bitte jeden Namen nur einmal eintragen.`);
    }
  }
  return { vorlageGruppen, vorlageMahlzeiten };
}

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
      {
        key: 'vorlageGruppen',
        label: 'Gruppenvorlage (Name | Faktor je Zeile)',
        initial: einstellungen.vorlageGruppen.map(({ name, faktor }) => `${name} | ${faktor}`).join('\n'),
        multiline: true,
        required: true,
      },
      {
        key: 'vorlageMahlzeiten',
        label: 'Mahlzeitenvorlage (eine Mahlzeit je Zeile)',
        initial: einstellungen.vorlageMahlzeiten.join('\n'),
        multiline: true,
        required: true,
      },
    ],
    confirm: 'Einstellungen für alle Essensplanungen speichern?',
    async run(values) {
      await request(`${essenPflege}/einstellungen`, {
        method: 'PUT',
        body: {
          etag: view.etag,
          einstellungen: {
            ...planningTemplates(values),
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
    actions: [{
      label: 'Planung endgültig löschen',
      confirm: `Planung „${plan.name}“ mit allen Daten endgültig löschen? Die Zugänge der Mitglieder werden ungültig.`,
      async run() {
        await request(`${essenPflege}/planungen/${plan.id}`, { method: 'DELETE', etag: plan.etag });
        return 'Planung gelöscht.';
      },
    }],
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
      async open() {
        const { planungen: current } = await request<EssenSteuerungView>(steuerungPath);
        const fresh = current.find(({ id }) => id === plan.id);
        return fresh ? managedPlanSection(fresh) : { title: plan.name, rows: [], empty: 'Diese Planung wurde gelöscht.' };
      },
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
