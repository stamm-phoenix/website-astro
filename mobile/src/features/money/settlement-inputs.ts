import type { AbrechnungSession } from 'api/lib/abrechnung-session';
import type { Action, Field, Section } from '../model';
import { date, join } from './format';
import { postalCode, sessionEditor, time } from './settlement-session';
import type { SessionEditor } from './settlement-session';

export function editedSession(
  session: AbrechnungSession,
  values: Record<string, string>,
  includeKjr: boolean
): AbrechnungSession {
  const update = (key: string, previous: string): string => values[key]?.trim() ?? previous;
  const deckblatt = {
    vorkalkulation: update('vorkalkulation', session.deckblatt.vorkalkulation),
    kalkulation: update('kalkulation', session.deckblatt.kalkulation),
  };
  if (!includeKjr) return { ...session, deckblatt };
  const kurzbeschreibung = {
    ...session.kurzbeschreibung,
    einleitung: update('einleitung', session.kurzbeschreibung.einleitung),
  };
  if (kurzbeschreibung.einleitung.length > 2000) throw new Error('Das Ziel der Aktion darf höchstens 2.000 Zeichen lang sein.');
  return {
    ...session,
    deckblatt,
    kurzbeschreibung,
    kjr: {
      ...session.kjr,
      ort: update('ort', session.kjr.ort),
      plz: values.plz === undefined ? session.kjr.plz : postalCode(values.plz),
      beginn: values.beginn === undefined ? session.kjr.beginn : time(values.beginn),
      ende: values.ende === undefined ? session.kjr.ende : time(values.ende),
    },
  };
}

function editInputs(editor: SessionEditor, includeKjr: boolean): Action {
  const { saved } = editor;
  const { deckblatt, kjr, kurzbeschreibung } = saved.session;
  const fields: Field[] = [
    { key: 'vorkalkulation', label: 'Vorkalkulation durch', initial: deckblatt.vorkalkulation },
    { key: 'kalkulation', label: 'Abrechnung durch', initial: deckblatt.kalkulation },
    ...(includeKjr ? [
      { key: 'ort', label: 'Veranstaltungsort', initial: kjr.ort },
      { key: 'plz', label: 'Postleitzahl des Veranstaltungsorts', initial: kjr.plz },
      { key: 'beginn', label: 'Beginn der Aktion', initial: kjr.beginn, placeholder: 'SS:MM' },
      { key: 'ende', label: 'Ende der Aktion', initial: kjr.ende, placeholder: 'SS:MM' },
      { key: 'einleitung', label: 'Ziel der Aktion', initial: kurzbeschreibung.einleitung, multiline: true },
    ] : []),
  ];
  return {
    label: 'Eingaben bearbeiten',
    fields,
    run: (values) => editor.save(editedSession(saved.session, values, includeKjr)),
  };
}

export async function settlementInputs(eventPath: string, includeKjr: boolean): Promise<Section> {
  const editor = await sessionEditor(eventPath);
  const { saved } = editor;
  const { deckblatt, kjr, kurzbeschreibung } = saved.session;
  const savedDay = date(saved.savedAt);
  const expiryDay = date(saved.deleteAfter);
  const canEdit = editor.editable;
  return {
    reload: () => settlementInputs(eventPath, includeKjr),
    title: 'Meine Eingaben',
    description: join(savedDay ? `Gespeichert am ${savedDay}` : undefined, expiryDay ? `Aufbewahrung bis ${expiryDay}` : undefined),
    rows: [
      ...(deckblatt.vorkalkulation ? [{ title: 'Vorkalkulation durch', subtitle: deckblatt.vorkalkulation }] : []),
      ...(deckblatt.kalkulation ? [{ title: 'Abrechnung durch', subtitle: deckblatt.kalkulation }] : []),
      ...(includeKjr && (kjr.ort || kjr.plz) ? [{ title: 'Veranstaltungsort', subtitle: [kjr.plz, kjr.ort].filter(Boolean).join(' ') }] : []),
      ...(includeKjr && kurzbeschreibung.einleitung ? [{ title: 'Ziel der Aktion', subtitle: kurzbeschreibung.einleitung }] : []),
      ...(includeKjr && kurzbeschreibung.tage.length ? [{
        title: 'Zeitplan',
        open: async () => ({
          title: 'Zeitplan',
          rows: kurzbeschreibung.tage.map((day) => ({
            title: date(day.datum) || day.datum,
            open: async () => ({
              title: date(day.datum) || day.datum,
              rows: day.bloecke.map((block) => ({ title: block.text, subtitle: [block.von, block.bis].filter(Boolean).join(' – ') })),
              empty: 'Keine Programmpunkte eingetragen.',
            }),
          })),
        }),
      }] : []),
    ],
    empty: canEdit ? 'Noch keine Angaben für diese Ansicht vorhanden.' : 'Für diese Aktion lassen sich keine Eingaben mehr speichern.',
    actions: canEdit ? [
      editInputs(editor, includeKjr),
      ...(saved.etag ? [{
        label: 'Meine Eingaben zurücksetzen',
        confirm: 'Alle persönlichen Ergänzungen für diese Abrechnung entfernen?',
        run: () => editor.save({
          zusatztag: false, excluded: {}, extra: [], betreuer: {}, plz: {},
          kjr: { ort: '', plz: '', beginn: '', ende: '' }, leihgebuehren: {},
          deckblatt: { vorkalkulation: '', kalkulation: '' }, betraege: {},
          kurzbeschreibung: { einleitung: '', tage: [] },
        }),
      }] : []),
    ] : [],
  };
}
