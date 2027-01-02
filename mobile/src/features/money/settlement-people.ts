import type { Abrechnung, AbrechnungPerson } from 'api/lib/abrechnung';
import type { AbrechnungSession } from 'api/lib/abrechnung-session';
import { isKjrBetreuer, kjrHerkunft, toKjrPerson } from '../../modules/generated/web/src/lib/kjrZuschuss';
import { origin } from '../../connection/api';
import { downloadFile } from '../../platform/files';
import type { Action, Field, Row, Section } from '../model';
import { join } from './format';
import { pdfAction } from '../pdf';
import { natural, postalCode, sessionEditor } from './settlement-session';
import type { SessionEditor } from './settlement-session';

const genderChoices = [
  { value: '', label: 'Keine Angabe' }, { value: 'w', label: 'Weiblich' },
  { value: 'm', label: 'Männlich' }, { value: 'd', label: 'Divers' },
];

type PostcodePlaces = Record<string, string[]>;
let addressPlaces: Promise<PostcodePlaces> | undefined;

async function postcodePlaces(): Promise<PostcodePlaces> {
  addressPlaces ??= fetch(`${origin}/abrechnung/plz-orte.json`, {
    credentials: 'omit', signal: AbortSignal.timeout(6000),
  }).then(async (response) => {
    if (!response.ok) throw new Error('Orte nicht verfügbar.');
    return await response.json() as PostcodePlaces;
  }).catch(() => {
    addressPlaces = undefined;
    return {};
  });
  return addressPlaces;
}

export function participants(data: Abrechnung, session: AbrechnungSession, places: PostcodePlaces = {}): AbrechnungPerson[] {
  return [...data.persons, ...session.extra].map((person) => {
    const entered = session.plz[person.id]?.trim();
    const plz = entered && /^\d{5}$/.test(entered) ? entered : person.plz;
    const fromPlz = plz !== person.plz || person.id.startsWith('extra-');
    const names = places[plz] ?? [];
    const matching = names.find((name) => name.toLocaleLowerCase('de') === person.ort?.trim().toLocaleLowerCase('de'));
    return {
      ...person,
      plz,
      ort: fromPlz ? matching ?? (names.join(' / ') || undefined) : person.ort,
      herkunft: kjrHerkunft(plz),
      betreuer: isKjrBetreuer(person.age, person.betreuer || session.betreuer[person.id]),
    };
  }).sort((a, b) => a.lastName.localeCompare(b.lastName, 'de') || a.firstName.localeCompare(b.firstName, 'de'));
}

export function kjrListAction(path: string, session: AbrechnungSession, persons: AbrechnungPerson[]): Action {
  return {
    label: 'KJR-Teilnahmeliste herunterladen',
    run: async () => {
      const body = {
        ort: session.kjr.ort.trim(), plz: session.kjr.plz.trim(), beginn: session.kjr.beginn, ende: session.kjr.ende,
        persons: persons.map(({ firstName, lastName, age, gender, plz, betreuer }) => ({
          firstName, lastName, age, gender, plz, betreuer,
        })),
      };
      return await downloadFile(`${path}/kjr-liste`, 'KJR-Teilnahmeliste.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body)
        ? 'KJR-Teilnahmeliste gespeichert.' : 'Speichern abgebrochen.';
    },
  };
}

function addPerson(editor: SessionEditor): Action {
  return {
    label: 'Person nachtragen',
    fields: [
      { key: 'firstName', label: 'Vorname' }, { key: 'lastName', label: 'Nachname' },
      { key: 'gender', label: 'Geschlecht', choices: genderChoices },
      { key: 'age', label: 'Alter' }, { key: 'plz', label: 'Postleitzahl' },
    ],
    run: (values) => {
      const firstName = values.firstName?.trim() ?? '';
      const lastName = values.lastName?.trim() ?? '';
      if (!firstName && !lastName) throw new Error('Bitte gib mindestens einen Namen an.');
      const gender = values.gender === 'w' || values.gender === 'm' || values.gender === 'd' ? values.gender : '';
      const age = natural(values.age, 120, 'Das Alter');
      const plz = postalCode(values.plz);
      const session = editor.saved.session;
      const used = new Set(session.extra.map(({ id }) => id));
      let suffix = Date.now();
      while (used.has(`extra-${suffix}`)) suffix++;
      const person = { ...toKjrPerson({ firstName, lastName, gender, age, plz }), id: `extra-${suffix}` };
      return editor.save({ ...session, extra: [...session.extra, person] });
    },
  };
}

function personRow(person: AbrechnungPerson, editor: SessionEditor, data: Abrechnung, reload: () => Promise<Section>): Row {
  const session = editor.saved.session;
  const title = `${person.firstName} ${person.lastName}`.trim();
  const extra = person.id.startsWith('extra-');
  const excluded = session.excluded[person.id];
  const base = [...data.persons, ...session.extra].find(({ id }) => id === person.id) ?? person;
  const editRole = data.event.zuschussfaehig && (person.age === null || person.age < 27);
  const fields: Field[] = [
    { key: 'plz', label: 'Postleitzahl', initial: person.plz },
    ...(editRole ? [{
      key: 'betreuer', label: 'Rolle', initial: person.betreuer ? 'ja' : 'nein',
      choices: [{ value: 'nein', label: 'Teilnehmer*in' }, { value: 'ja', label: 'Betreuer*in' }],
    }] : []),
  ];
  return {
    title,
    subtitle: join(excluded ? 'Nicht in der Abrechnung' : undefined, extra ? 'Nachgetragen' : undefined,
      data.ich?.includes(person.id) ? 'Ich' : undefined, editRole || person.betreuer ? (person.betreuer ? 'Betreuer*in' : 'Teilnehmer*in') : undefined),
    open: async () => ({
      title,
      reload,
      rows: [
        { title: 'Postleitzahl', detail: person.plz || 'Keine Angabe' },
        { title: 'Alter', detail: person.age === null ? 'Keine Angabe' : String(person.age) },
        { title: 'Wohnort', detail: person.ort || 'Keine Angabe' },
      ],
      actions: !editor.editable ? [] : [
        {
          label: 'Angaben bearbeiten', fields,
          run: (values) => {
            const plz = { ...session.plz };
            const value = postalCode(values.plz);
            if (value && value !== base.plz) plz[person.id] = value;
            else delete plz[person.id];
            const betreuer = { ...session.betreuer };
            if (editRole) {
              if (values.betreuer === 'ja') betreuer[person.id] = true;
              else delete betreuer[person.id];
            }
            return editor.save({ ...session, plz, betreuer });
          },
        },
        {
          label: excluded ? 'In die Abrechnung aufnehmen' : 'Aus der Abrechnung ausschließen',
          run: () => {
            const next = { ...session.excluded };
            if (excluded) delete next[person.id];
            else next[person.id] = true;
            return editor.save({ ...session, excluded: next });
          },
        },
        ...(extra ? [{
          label: 'Nachgetragene Person entfernen',
          confirm: `${title} aus der Teilnehmendenliste entfernen?`,
          run: () => {
            const { [person.id]: _excluded, ...excluded } = session.excluded;
            const { [person.id]: _betreuer, ...betreuer } = session.betreuer;
            const { [person.id]: _plz, ...plz } = session.plz;
            return editor.save({ ...session, excluded, betreuer, plz, extra: session.extra.filter(({ id }) => id !== person.id) });
          },
        }] : []),
      ],
    }),
  };
}

export async function peopleSection(path: string, data: Abrechnung, selected?: string): Promise<Section> {
  const editor = await sessionEditor(path);
  const session = editor.saved.session;
  const places = session.extra.length || Object.keys(session.plz).length ? await postcodePlaces() : {};
  const persons = participants(data, session, places);
  const active = persons.filter(({ id }) => !session.excluded[id]);
  const all = persons.map((person) => personRow(person, editor, data, () => peopleSection(path, data, person.id)));
  const row = selected ? all.find((_, index) => persons[index].id === selected) : undefined;
  if (row?.open) return row.open();
  return {
    title: 'Teilnehmende',
    reload: () => peopleSection(path, data),
    rows: all,
    empty: 'Keine bestätigten Teilnehmenden.',
    actions: [
      ...(editor.editable ? [addPerson(editor),
        ...Object.keys(session.excluded).length ? [{
          label: 'Alle in die Abrechnung aufnehmen',
          run: () => editor.save({ ...session, excluded: {} }),
        }] : [],
        {
          label: 'Teilnehmendenliste zurücksetzen',
          confirm: 'Ausschlüsse, nachgetragene Personen, Rollen und geänderte Postleitzahlen entfernen?',
          run: () => editor.save({ ...session, excluded: {}, extra: [], betreuer: {}, plz: {} }),
        },
      ] : []),
      ...(data.event.zuschussfaehig ? [kjrListAction(path, session, active)] : []),
      pdfAction('Teilnehmende als PDF', 'Teilnehmende', `Teilnehmende-${data.event.title}`,
        [data.event.title, '', ...active.map((person) => join(`${person.firstName} ${person.lastName}`, person.plz,
          person.ort, person.betreuer ? 'Betreuer*in' : 'Teilnehmer*in'))]),
    ],
  };
}
