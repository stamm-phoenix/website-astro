import type {
  AbstimmungDetail, AbstimmungEingabe, AbstimmungUebersicht,
} from 'api/lib/abstimmung-model';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { day } from './text';
import { voteMailActions } from './vote-mail';

const path = '/api/intern/pflege/abstimmungen';
const yes = { label: 'Ja', value: 'yes' };
const maybe = { label: 'Vielleicht', value: 'maybe' };
const no = { label: 'Nein', value: 'no' };
const visibility = [
  { label: 'Antworten für alle sichtbar', value: 'offen' },
  { label: 'Nur Namen für alle sichtbar', value: 'anonym' },
  { label: 'Nur Anzahl für alle sichtbar', value: 'geheim' },
];

export function ballot(
  vote: Pick<AbstimmungDetail, 'optionen' | 'maxAuswahl' | 'vielleichtErlaubt'>,
  values: Record<string, string>,
): { gewaehlt: number[]; vielleicht: number[] } {
  const gewaehlt = vote.optionen.filter(({ id }) => values[id] === 'yes').map(({ id }) => id);
  const vielleicht = vote.optionen.filter(({ id }) => values[id] === 'maybe').map(({ id }) => id);
  if (vote.maxAuswahl !== null && gewaehlt.length > vote.maxAuswahl) {
    throw new Error(`Du kannst höchstens ${vote.maxAuswahl} Optionen mit „Ja“ wählen.`);
  }
  if (!vote.vielleichtErlaubt && vielleicht.length) throw new Error('„Vielleicht“ ist hier nicht möglich.');
  return { gewaehlt, vielleicht };
}

function answerAction(vote: AbstimmungDetail): Action {
  return {
    label: vote.ich?.geantwortet ? 'Antwort ändern' : 'Abstimmen',
    confirm: 'Deine Auswahl wird als Antwort gespeichert. „Nein“ zählt als keine Zustimmung.',
    fields: vote.optionen.map(({ id, text }) => ({
      key: String(id),
      label: text,
      initial: vote.ich?.gewaehlt.includes(id) ? 'yes' : vote.ich?.vielleicht.includes(id) ? 'maybe' : 'no',
      choices: vote.vielleichtErlaubt ? [yes, maybe, no] : [yes, no],
    })),
    async run(values) {
      await request(`${path}/${vote.id}/stimme`, { method: 'PUT', body: ballot(vote, values) });
      return 'Antwort gespeichert.';
    },
  };
}

function statusAction(vote: AbstimmungDetail): Action {
  return {
    label: vote.geschlossen ? 'Wieder öffnen' : 'Abstimmung beenden',
    confirm: vote.geschlossen ? 'Danach können alle wieder abstimmen.' : 'Danach können keine neuen Stimmen abgegeben werden.',
    async run() {
      await request(`${path}/${vote.id}`, {
        method: 'PATCH', body: { etag: vote.etag, geschlossen: !vote.geschlossen },
      });
      return vote.geschlossen ? 'Abstimmung geöffnet.' : 'Abstimmung beendet.';
    },
  };
}

export function voteRows(vote: AbstimmungDetail): Row[] {
  const rows: Row[] = vote.optionen.map((option) => ({
    title: option.text,
    subtitle: vote.zahlenVerborgen
      ? undefined
      : `${option.stimmen} Ja${vote.vielleichtErlaubt ? ` · ${option.vielleicht} Vielleicht` : ''}`,
    detail: vote.ich?.geantwortet
      ? `Deine Antwort: ${vote.ich.gewaehlt.includes(option.id) ? 'Ja' : vote.ich.vielleicht.includes(option.id) ? 'Vielleicht' : 'Nein'}`
      : undefined,
  }));
  if (vote.einsicht !== 'anzahl' && vote.antworten.length) {
    rows.push({
      title: 'Wer abgestimmt hat',
      open: async () => ({
        title: 'Antworten',
        rows: vote.antworten.map((answer) => ({
          title: answer.name,
          detail: vote.einsicht === 'alles'
            ? vote.optionen.flatMap(({ id, text }) => {
                if (answer.gewaehlt.includes(id)) return [`Ja: ${text}`];
                if (answer.vielleicht.includes(id)) return [`Vielleicht: ${text}`];
                return [];
              }).join('\n') || 'Keine Zustimmung'
            : undefined,
        })),
      }),
    });
  }
  return rows;
}

async function voteDetail(id: number): Promise<Section> {
  const vote = await request<AbstimmungDetail>(`${path}/${id}`);
  const summary = [
    vote.geschlossen ? 'Beendet' : 'Offen',
    vote.anzahlAntworten === 1 ? '1 Antwort' : `${vote.anzahlAntworten} Antworten`,
    vote.maxAuswahl === null ? '' : `Höchstens ${vote.maxAuswahl} mit „Ja“`,
  ].filter(Boolean).join(' · ');
  return {
    reload: () => voteDetail(id),
    title: vote.titel,
    description: [summary, vote.beschreibung, vote.zahlenVerborgen ? 'Die Zahlen je Option erscheinen ab drei Antworten.' : ''].filter(Boolean).join('\n\n'),
    actions: [
      ...(vote.geschlossen ? [] : [answerAction(vote)]),
      ...(vote.eigene ? [editVote(vote), statusAction(vote), deleteVote(vote)] : []),
      ...voteMailActions(`${path}/${id}`, vote),
    ],
    rows: [
      ...voteRows(vote),
      ...(vote.eigene && vote.teilnahmen ? [{
        title: 'Teilnehmende',
        subtitle: `${vote.teilnahmen.length} Personen`,
        open: async () => ({
          title: 'Teilnehmende',
          rows: (vote.teilnahmen ?? []).map((person) => ({
            title: person.name,
            subtitle: person.geantwortet ? 'Abgestimmt' : 'Antwort steht aus',
            detail: [
              person.email,
              person.eingeladenAm ? `Eingeladen am ${day(person.eingeladenAm)}` : '',
              person.erinnertAm ? `Erinnert am ${day(person.erinnertAm)}` : '',
              person.mailStatus === 'versucht' ? 'Mailversand unklar' : '',
            ].filter(Boolean).join('\n'),
          })),
        }),
      }] : []),
    ],
  };
}

export function newVote(values: Record<string, string>): AbstimmungEingabe {
  const titel = values.title.trim();
  const beschreibung = values.description.trim();
  const options = values.options.split(/\r?\n/).map((text) => text.trim()).filter(Boolean);
  if (!titel || titel.length > 200 || beschreibung.length > 2000) throw new Error('Prüfe Frage und Beschreibung.');
  if (options.length < 2 || options.length > 40 || options.some((text) => text.length > 200)) {
    throw new Error('Gib 2 bis 40 Optionen mit je höchstens 200 Zeichen ein.');
  }
  if (new Set(options.map((text) => text.toLowerCase())).size !== options.length) {
    throw new Error('Jede Option darf nur einmal in der Liste stehen.');
  }
  const max = values.max.trim();
  const maxAuswahl = max === '' ? null : Number(max);
  if (maxAuswahl !== null && (!/^\d+$/.test(max) || maxAuswahl < 1 || maxAuswahl > options.length)) {
    throw new Error('Die Höchstzahl muss zwischen 1 und der Zahl der Optionen liegen.');
  }
  const sichtbarkeit = values.visibility;
  if (sichtbarkeit !== 'offen' && sichtbarkeit !== 'anonym' && sichtbarkeit !== 'geheim') {
    throw new Error('Wähle, wer die Antworten sehen darf.');
  }
  return {
    titel, beschreibung, maxAuswahl, sichtbarkeit, vielleichtErlaubt: values.maybe === 'yes',
    optionen: options.map((text) => ({ text })), bekannteStimmen: {},
  };
}

const createVote: Action = {
  label: 'Abstimmung anlegen',
  fields: [
    { key: 'title', label: 'Frage', required: true },
    { key: 'description', label: 'Beschreibung', multiline: true },
    { key: 'options', label: 'Optionen · eine pro Zeile', multiline: true, required: true },
    { key: 'max', label: 'Höchstens so viele Ja-Stimmen pro Person', placeholder: 'Beliebig' },
    { key: 'maybe', label: 'Vielleicht erlauben', initial: 'no', choices: [no, yes] },
    {
      key: 'visibility', label: 'Wer sieht die Antworten?', initial: 'geheim',
      choices: visibility,
    },
  ],
  async run(values) {
    await request(path, { method: 'POST', body: newVote(values) });
    return 'Abstimmung angelegt.';
  },
};

export function editedVote(vote: AbstimmungDetail, values: Record<string, string>): AbstimmungEingabe {
  const kept = vote.optionen.flatMap(({ id }) => {
    const text = values[`option-${id}`]?.trim();
    return text ? [{ id, text }] : [];
  });
  const added = values.options.split(/\r?\n/).map((text) => text.trim()).filter(Boolean).map((text) => ({ text }));
  const optionen = [...kept, ...added];
  const input = newVote({ ...values, options: optionen.map(({ text }) => text).join('\n') });
  return {
    ...input,
    optionen,
    bekannteStimmen: Object.fromEntries(vote.optionen.map(({ id, stimmen, vielleicht }) => [id, stimmen + vielleicht])),
  };
}

function editVote(vote: AbstimmungDetail): Action {
  const existing: Field[] = vote.optionen.map(({ id, text, stimmen, vielleicht }, index) => ({
    key: `option-${id}`,
    label: `Option ${index + 1}${stimmen + vielleicht ? ` · ${stimmen + vielleicht} Stimmen` : ''}`,
    initial: text,
    placeholder: 'Leer lassen, um die Option zu entfernen',
  }));
  return {
    label: 'Abstimmung bearbeiten',
    confirm: 'Beim Entfernen einer Option gehen ihre Stimmen verloren. Beim Umbenennen bleiben sie erhalten.',
    fields: [
      { key: 'title', label: 'Frage', initial: vote.titel, required: true },
      { key: 'description', label: 'Beschreibung', initial: vote.beschreibung, multiline: true },
      ...existing,
      { key: 'options', label: 'Neue Optionen · eine pro Zeile', multiline: true },
      { key: 'max', label: 'Höchstens so viele Ja-Stimmen pro Person', initial: String(vote.maxAuswahl ?? ''), placeholder: 'Beliebig' },
      { key: 'maybe', label: 'Vielleicht erlauben', initial: vote.vielleichtErlaubt ? 'yes' : 'no',
        choices: vote.optionen.some((option) => option.vielleicht > 0) ? [yes] : [no, yes] },
      { key: 'visibility', label: 'Wer sieht die Antworten?', initial: vote.sichtbarkeit,
        choices: vote.anzahlAntworten ? visibility.slice(visibility.findIndex(({ value }) => value === vote.sichtbarkeit)) : visibility },
    ],
    async run(values) {
      await request(`${path}/${vote.id}`, {
        method: 'PATCH', body: { ...editedVote(vote, values), etag: vote.etag },
      });
      return 'Abstimmung gespeichert.';
    },
  };
}

function deleteVote(vote: AbstimmungDetail): Action {
  return {
    label: 'Abstimmung löschen',
    confirm: `„${vote.titel}“ und alle Antworten werden dauerhaft gelöscht.`,
    async run() {
      await request(`${path}/${vote.id}`, { method: 'DELETE', etag: vote.etag });
      return { title: vote.titel, description: 'Abstimmung gelöscht.', rows: [], empty: '' };
    },
  };
}

export async function votes(): Promise<Section> {
  const items = await request<AbstimmungUebersicht[]>(path);
  return {
    actions: [createVote],
    empty: 'Keine Abstimmungen.',
    rows: items.map((item) => ({
      title: item.titel,
      subtitle: [item.geschlossen ? 'Beendet' : item.ichGeantwortet ? 'Abgestimmt' : 'Offen', item.antworten === 1 ? '1 Antwort' : `${item.antworten} Antworten`, day(item.erstelltAm)].filter(Boolean).join(' · '),
      open: () => voteDetail(item.id),
    })),
  };
}
