import type {
  SchnupperAntwortErgebnis,
  SchnupperStatus,
  StaffSchnupperAnfrage,
} from 'api/lib/schnupper-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { berlinToday, dayLabel, details, isDay, stufen } from './presentation';

const path = '/api/intern/pflege/schnupperanfragen';
const labels: Record<SchnupperStatus, string> = {
  offen: 'Offen',
  bestaetigt: 'Bestätigt',
  abgesagt: 'Abgesagt',
};

function titleOf(item: StaffSchnupperAnfrage): string {
  return `${item.kindVorname || 'Kind'}, ${item.alter} Jahre`;
}

function answer(item: StaffSchnupperAnfrage, confirm: boolean): Action {
  const message = {
    key: 'antwort',
    label: 'Nachricht an die Familie',
    multiline: true,
    initial: item.antwort,
  };
  const termin = item.termin;
  return {
    label: confirm ? (termin ? 'Neuen Termin schicken' : 'Termin bestätigen') : 'Absagen',
    confirm: confirm
      ? `Den Termin speichern und eine Bestätigung an ${item.name} senden?`
      : `Die Anfrage absagen und ${item.name} per E-Mail informieren?`,
    fields: confirm
      ? [
          {
            key: 'stufe',
            label: 'Stufe',
            initial: item.stufe,
            required: true,
            choices: Object.entries(stufen).map(([value, label]) => ({ value, label })),
          },
          {
            key: 'datum',
            label: 'Datum',
            initial: termin?.datum,
            required: true,
            placeholder: 'JJJJ-MM-TT',
          },
          {
            key: 'zeit',
            label: 'Uhrzeit',
            initial: termin?.zeit,
            required: true,
            placeholder: 'HH:MM',
          },
          { key: 'ort', label: 'Treffpunkt', initial: termin?.ort },
          message,
        ]
      : [message],
    async run(values) {
      const antwort = values.antwort?.trim() ?? '';
      const datum = values.datum?.trim() ?? '';
      const zeit = values.zeit?.trim() ?? '';
      if (confirm && (!isDay(datum) || datum < berlinToday())) {
        throw new Error('Gib ein gültiges Datum ab heute ein (JJJJ-MM-TT).');
      }
      if (confirm && !/^([01]\d|2[0-3]):[0-5]\d$/.test(zeit))
        throw new Error('Gib eine Uhrzeit wie 17:00 ein.');
      const result = await request<SchnupperAntwortErgebnis>(
        `${path}/${item.id}/${confirm ? 'bestaetigen' : 'absagen'}`,
        {
          method: 'POST',
          body: {
            etag: item.etag,
            antwort,
            ...(confirm ? { stufe: values.stufe, datum, zeit, ort: values.ort?.trim() ?? '' } : {}),
          },
        },
      );
      if (result.ueberholt) return 'Inzwischen wurde eine neuere Antwort gespeichert.';
      if (!result.mailSent)
        return `Antwort gespeichert. Die E-Mail wurde nicht gesendet. Schreib bitte an ${item.email}.`;
      return confirm ? 'Termin bestätigt. E-Mail gesendet.' : 'Anfrage abgesagt. E-Mail gesendet.';
    },
  };
}

async function loadDetail(id: number): Promise<Section> {
  const items = await request<StaffSchnupperAnfrage[]>(path);
  const item = items.find((entry) => entry.id === id);
  if (!item) return { rows: [], empty: 'Die Anfrage ist nicht mehr verfügbar.' };
  const actions = [answer(item, true)];
  if (item.status !== 'abgesagt') actions.push(answer(item, false));
  actions.push({
    label: 'Anfrage löschen',
    confirm: `Die Anfrage von ${item.name} endgültig löschen? Die Familie bekommt dabei keine E-Mail.`,
    async run() {
      await request(`${path}/${item.id}`, { method: 'DELETE', etag: item.etag });
      return 'Anfrage gelöscht.';
    },
  });
  return {
    title: titleOf(item),
    description: `${labels[item.status]} · ${stufen[item.stufe]}`,
    rows: details([
      ['Termin', item.termin && `${dayLabel(item.termin.datum)} · ${item.termin.zeit}`],
      ['Treffpunkt', item.termin?.ort],
      ['Wunschzeit', item.wunschzeit],
      ['Kontakt', item.name],
      ['E-Mail', item.email],
      ['Telefon', item.telefon],
      ['Nachricht der Familie', item.nachricht],
      ['Antwort', item.antwort],
      [
        'E-Mail-Versand',
        item.status === 'offen'
          ? ''
          : item.antwortMail === true
            ? 'Gesendet'
            : item.antwortMail === false
              ? 'Fehlgeschlagen'
              : 'Unklar',
      ],
      ['Eingegangen', dayLabel(item.createdAt)],
    ]),
    actions,
  };
}

function requestRow(item: StaffSchnupperAnfrage): Row {
  return {
    title: titleOf(item),
    subtitle: `${stufen[item.stufe]} · ${item.name}`,
    detail: item.termin ? `${dayLabel(item.termin.datum)} · ${item.termin.zeit}` : item.wunschzeit,
    open: () => loadDetail(item.id),
  };
}

export async function schnupperanfragen(): Promise<Section> {
  const items = await request<StaffSchnupperAnfrage[]>(path);
  return {
    rows: (Object.keys(labels) as SchnupperStatus[]).map((status) => ({
      title: labels[status],
      subtitle: String(items.filter((item) => item.status === status).length),
      async open() {
        const updated = await request<StaffSchnupperAnfrage[]>(path);
        return {
          title: labels[status],
          empty: 'Keine Anfragen.',
          rows: updated.filter((item) => item.status === status).map(requestRow),
        };
      },
    })),
  };
}
