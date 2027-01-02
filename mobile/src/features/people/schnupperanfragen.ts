import type {
  SchnupperAntwortErgebnis,
  SchnupperStatus,
  StaffSchnupperAnfrage,
} from 'api/lib/schnupper-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { berlinToday, dayLabel, details, isDay, matches, stufen } from './presentation';

const path = '/api/intern/pflege/schnupperanfragen';
const labels: Record<SchnupperStatus, string> = {
  offen: 'Offen',
  bestaetigt: 'Bestätigt',
  abgesagt: 'Abgesagt',
};
type Filter = SchnupperStatus | 'alle';
const filters: Record<Filter, string> = { ...labels, alle: 'Alle' };

function titleOf(item: StaffSchnupperAnfrage): string {
  return `${item.kindVorname || 'Kind'}, ${item.alter} Jahre`;
}

function answer(item: StaffSchnupperAnfrage, confirm: boolean): Action {
  const message = {
    key: 'antwort',
    label: 'Nachricht an die Familie',
    multiline: true,
    initial: item.antwortMail === false && confirm === (item.status === 'bestaetigt')
      ? item.antwort
      : '',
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
      if (result.ueberholt)
        return `Inzwischen hat jemand anderes geantwortet. Aktueller Stand: ${labels[result.anfrage.status]}.`;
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
    reload: () => loadDetail(id),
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
              ? `Fehlgeschlagen. Schreib bitte selbst an ${item.email}.`
              : `Unklar. Schreib bitte selbst an ${item.email}.`,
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

function list(items: StaffSchnupperAnfrage[], filter: Filter, query: string): Section {
  const found = items.filter((item) => matches(query, [item.kindVorname, item.name, item.email]));
  const rows = found.filter((item) => filter === 'alle' || item.status === filter).map(requestRow);
  return {
    title: filters[filter],
    reload: () => loadList(filter, query),
    actions: [search(filter, query)],
    rows,
    empty: 'Keine passenden Anfragen.',
  };
}

async function loadList(filter: Filter, query: string): Promise<Section> {
  return list(await request<StaffSchnupperAnfrage[]>(path), filter, query);
}

function search(filter: Filter, query = ''): Action {
  return {
    label: 'Anfrage suchen',
    fields: [{ key: 'query', label: 'Name oder E-Mail-Adresse', initial: query }],
    run: ({ query }) => loadList(filter, query?.trim() ?? ''),
  };
}

export async function schnupperanfragen(): Promise<Section> {
  const items = await request<StaffSchnupperAnfrage[]>(path);
  return {
    actions: [search('alle')],
    rows: (Object.keys(filters) as Filter[]).map((filter) => ({
      title: filters[filter],
      subtitle: String(items.filter((item) => filter === 'alle' || item.status === filter).length),
      open: () => loadList(filter, ''),
    })),
  };
}
