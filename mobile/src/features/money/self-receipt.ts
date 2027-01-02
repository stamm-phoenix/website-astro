import {
  GRUENDE,
  MAX_POSITIONEN,
  ZAHLUNGSARTEN,
  eigenbelegSumme,
  grundText,
  leererEigenbeleg,
  pruefeEigenbeleg,
} from '../../modules/generated/web/src/lib/eigenbeleg';
import type { Eigenbeleg } from '../../modules/generated/web/src/lib/eigenbeleg';
import { parseEuroToCent } from '../../modules/generated/web/src/lib/belege';
import type { Action, Field, Section } from '../model';
import { date, euro, today, validDay } from './format';
import { pdfAction } from '../pdf';

function metadataFields(beleg: Eigenbeleg): Field[] {
  return [
    { key: 'aussteller', label: 'Ausgelegt von', initial: beleg.aussteller, required: true },
    { key: 'empfaenger', label: 'Bezahlt an', initial: beleg.empfaenger, required: true },
    { key: 'zahlungsdatum', label: 'Zahlungsdatum', initial: beleg.zahlungsdatum, placeholder: 'JJJJ-MM-TT', required: true },
    { key: 'zahlungsart', label: 'Zahlungsart', initial: beleg.zahlungsart, choices: ZAHLUNGSARTEN.map(({ id, label }) => ({ label, value: id })) },
    { key: 'anlass', label: 'Aktion oder Zweck', initial: beleg.anlass, required: true },
    { key: 'grund', label: 'Grund für den Eigenbeleg', initial: beleg.grund, choices: GRUENDE.map(({ id, label }) => ({ label, value: id })) },
    { key: 'grundText', label: 'Begründung bei „Anderer Grund“', initial: beleg.grundText, multiline: true },
    { key: 'ort', label: 'Ausstellungsort', initial: beleg.ort, required: true },
    { key: 'datum', label: 'Ausstellungsdatum', initial: beleg.datum, placeholder: 'JJJJ-MM-TT', required: true },
  ];
}

function preview(beleg: Eigenbeleg): Section {
  const title = 'Eigenbeleg-Entwurf';
  return {
    title,
    description: 'Dieser Entwurf gilt für die aktuelle Ansicht.',
    rows: [
      { title: 'Ausgelegt von', subtitle: beleg.aussteller },
      { title: 'Bezahlt an', subtitle: beleg.empfaenger },
      { title: 'Zahlung', subtitle: [date(beleg.zahlungsdatum), ZAHLUNGSARTEN.find(({ id }) => id === beleg.zahlungsart)?.label].join(' · ') },
      { title: 'Aktion oder Zweck', subtitle: beleg.anlass },
      ...beleg.positionen.map((position, index) => ({
        title: position.beschreibung,
        detail: euro(parseEuroToCent(position.betrag) ?? 0),
        actions: [
          editPosition(beleg, index),
          ...(beleg.positionen.length > 1 ? [{
            label: 'Posten entfernen',
            run: async () => preview({ ...beleg, positionen: beleg.positionen.filter((_, i) => index !== i) }),
          }] : []),
        ],
      })),
      { title: 'Summe', detail: euro(eigenbelegSumme(beleg)) },
      { title: 'Grund', subtitle: grundText(beleg) },
      { title: 'Ausgestellt', subtitle: [beleg.ort, date(beleg.datum)].join(' · ') },
    ],
    actions: [
      ...(beleg.positionen.length < MAX_POSITIONEN ? [editPosition(beleg, beleg.positionen.length)] : []),
      form(beleg, false),
      pdfAction('Eigenbeleg als PDF', 'Eigenbeleg', `Eigenbeleg-${beleg.datum}`, [
        'Ersatzbeleg für eine Ausgabe ohne Originalbeleg', '',
        `Ausgelegt von: ${beleg.aussteller}`, `Bezahlt an: ${beleg.empfaenger}`,
        `Datum der Zahlung: ${date(beleg.zahlungsdatum)}`,
        `Zahlungsart: ${ZAHLUNGSARTEN.find(({ id }) => id === beleg.zahlungsart)?.label ?? ''}`,
        `Aktion / Zweck: ${beleg.anlass}`, '',
        ...beleg.positionen.map((position) => `${position.beschreibung}  ${euro(parseEuroToCent(position.betrag) ?? 0)}`),
        `Summe: ${euro(eigenbelegSumme(beleg))}`, '',
        `Warum gibt es keinen Originalbeleg? ${grundText(beleg)}`, '',
        `Ich bestätige, dass ich den Betrag von ${euro(eigenbelegSumme(beleg))} für den DPSG Stamm Phoenix bezahlt habe, dass es dafür keinen anderen Beleg gibt und dass ich ihn nicht anderweitig zur Erstattung eingereicht habe.`,
        `${beleg.ort}, ${date(beleg.datum)}`, '', '', '________________________________________',
        `Unterschrift ${beleg.aussteller}`, '', '', '________________________________________',
        'Sachlich richtig: Datum, Unterschrift Kasse oder Vorstand',
      ]),
    ],
  };
}

function editPosition(beleg: Eigenbeleg, index: number): Action {
  const previous = beleg.positionen[index];
  return {
    label: previous ? 'Posten bearbeiten' : 'Posten hinzufügen',
    fields: [
      { key: 'beschreibung', label: 'Was wurde bezahlt?', initial: previous?.beschreibung, required: true },
      { key: 'betrag', label: 'Betrag in €', initial: previous?.betrag, required: true },
    ],
    run: async (values) => {
      const position = { beschreibung: values.beschreibung?.trim() ?? '', betrag: values.betrag?.trim() ?? '' };
      if (!position.beschreibung || position.beschreibung.length > 200) {
        throw new Error('Bitte beschreibe den Posten mit bis zu 200 Zeichen.');
      }
      if (parseEuroToCent(position.betrag) === null || position.betrag.length > 12) {
        throw new Error('Bitte gib einen positiven Betrag wie 12,30 an.');
      }
      const positionen = [...beleg.positionen];
      positionen[index] = position;
      return preview({ ...beleg, positionen });
    },
  };
}

function form(beleg: Eigenbeleg, create: boolean): Action {
  const fields = metadataFields(beleg);
  if (create) fields.splice(5, 0,
    { key: 'beschreibung', label: 'Was wurde bezahlt?', required: true },
    { key: 'betrag', label: 'Betrag in €', required: true }
  );
  return {
    label: create ? 'Eigenbeleg vorbereiten' : 'Eigenbeleg bearbeiten',
    fields,
    run: async (values) => {
      const day = today();
      const entry = (key: string): string => values[key]?.trim() ?? '';
      const next: Eigenbeleg = {
        aussteller: entry('aussteller'),
        empfaenger: entry('empfaenger'),
        zahlungsdatum: entry('zahlungsdatum'),
        zahlungsart: ZAHLUNGSARTEN.find(({ id }) => id === values.zahlungsart)?.id ?? beleg.zahlungsart,
        anlass: entry('anlass'),
        grund: GRUENDE.find(({ id }) => id === values.grund)?.id ?? beleg.grund,
        grundText: entry('grundText'),
        ort: entry('ort'),
        datum: entry('datum'),
        positionen: create ? [{ beschreibung: entry('beschreibung'), betrag: entry('betrag') }] : beleg.positionen,
      };
      if (!validDay(next.zahlungsdatum, day) || !validDay(next.datum, day)) {
        throw new Error('Bitte gib gültige Daten im Format JJJJ-MM-TT ein.');
      }
      const errors = Object.values(pruefeEigenbeleg(next, day));
      if (errors[0]) throw new Error(errors[0]);
      const textLengths = [next.aussteller.length > 100, next.empfaenger.length > 120, next.anlass.length > 120,
        next.ort.length > 80, next.grundText.length > 500,
        ...next.positionen.map((position) => position.beschreibung.length > 200 || position.betrag.length > 12)];
      if (textLengths.some(Boolean)) throw new Error('Bitte kürze die längeren Angaben im Eigenbeleg.');
      return preview(next);
    },
  };
}

export async function selfReceipt(): Promise<Section> {
  return {
    rows: [],
    actions: [form(leererEigenbeleg('', today()), true)],
  };
}
