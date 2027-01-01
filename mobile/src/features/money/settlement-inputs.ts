import type { AbrechnungEingabe, AbrechnungSession } from 'api/lib/abrechnung-session';
import { request } from '../../connection/api';
import type { Action, Field, Section } from '../model';
import { date, join, today } from './format';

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
      plz: update('plz', session.kjr.plz),
    },
  };
}

function editInputs(path: string, saved: AbrechnungEingabe, includeKjr: boolean): Action {
  const { deckblatt, kjr, kurzbeschreibung } = saved.session;
  const fields: Field[] = [
    { key: 'vorkalkulation', label: 'Vorkalkulation durch', initial: deckblatt.vorkalkulation },
    { key: 'kalkulation', label: 'Abrechnung durch', initial: deckblatt.kalkulation },
    ...(includeKjr ? [
      { key: 'ort', label: 'Veranstaltungsort', initial: kjr.ort },
      { key: 'plz', label: 'Postleitzahl des Veranstaltungsorts', initial: kjr.plz },
      { key: 'einleitung', label: 'Ziel der Aktion', initial: kurzbeschreibung.einleitung, multiline: true },
    ] : []),
  ];
  return {
    label: 'Eingaben bearbeiten',
    fields,
    run: async (values) => {
      const session = editedSession(saved.session, values, includeKjr);
      if (JSON.stringify(session) === JSON.stringify(saved.session)) return 'Keine Änderungen.';
      await request<AbrechnungEingabe>(path, { method: 'PUT', body: { session, etag: saved.etag } });
      return 'Deine Eingaben wurden gespeichert.';
    },
  };
}

export async function settlementInputs(eventPath: string, includeKjr: boolean): Promise<Section> {
  const path = `${eventPath}/eingaben`;
  const saved = await request<AbrechnungEingabe>(path);
  const { deckblatt, kjr, kurzbeschreibung } = saved.session;
  const savedDay = date(saved.savedAt);
  const expiryDay = date(saved.deleteAfter);
  const canEdit = saved.deleteAfter !== null && saved.deleteAfter >= today();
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
    actions: canEdit ? [editInputs(path, saved, includeKjr)] : [],
  };
}
