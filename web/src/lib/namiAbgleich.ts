/**
 * Views, search and labels of the module „Nami-Abgleich“ (`docs/nami-abgleich.md`). The
 * comparison itself runs in the API (`api/lib/nami-abgleich.ts`).
 */
import type {
  AbgleichFeld,
  AbgleichPaar,
  AbgleichPerson,
  AbgleichVerbindung,
  NamiAbgleichData,
} from '../../../api/lib/nami-abgleich-model';

export type {
  AbgleichFeld,
  AbgleichPaar,
  AbgleichPerson,
  NamiAbgleichData,
} from '../../../api/lib/nami-abgleich-model';

export type NamiAbgleichAnsicht = 'unterschiede' | 'nur-nami' | 'nur-campflow' | 'gleich';

export const ANSICHTEN: { value: NamiAbgleichAnsicht; label: string }[] = [
  { value: 'unterschiede', label: 'Mit Unterschieden' },
  { value: 'nur-nami', label: 'Nur in NaMi' },
  { value: 'nur-campflow', label: 'Nur in CampFlow' },
  { value: 'gleich', label: 'Übereinstimmend' },
];

/** Pairs found by a weak key; a person should check that they really are the same. */
export function unsicher(verbindung: AbgleichVerbindung): boolean {
  return verbindung === 'geburtsdatum' || verbindung === 'name';
}

export const VERBINDUNG_LABEL: Record<AbgleichVerbindung, string> = {
  mitgliedsnummer: 'Gefunden über die Mitgliedsnummer',
  'name-geburtsdatum': 'Gefunden über Name und Geburtsdatum',
  geburtsdatum: 'Nur über Geburtsdatum und einen Namen gefunden',
  name: 'Nur über den Namen gefunden',
};

export function unterschiede(paar: AbgleichPaar): number {
  return paar.felder.filter((feld) => feld.gleich === false).length;
}

/** Fields one list could not deliver; they are neither a difference nor a match. */
export function nichtGeladen(paar: AbgleichPaar): number {
  return paar.felder.filter((feld) => feld.gleich === null).length;
}

/** A pair to check: it has differences, fields not loaded or was found by a weak key. */
function zuPruefen(paar: AbgleichPaar): boolean {
  return unterschiede(paar) > 0 || nichtGeladen(paar) > 0 || unsicher(paar.verbindung);
}

function fold(value: string): string {
  return value
    .toLocaleLowerCase('de')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function personName(person: AbgleichPerson): string {
  return [person.vorname, person.nachname].filter(Boolean).join(' ') || 'Ohne Namen';
}

function passt(person: AbgleichPerson, suche: string): boolean {
  const query = fold(suche.trim());
  if (!query) return true;
  return [personName(person), person.mitgliedsnummer].some((value) => fold(value).includes(query));
}

/** Whether the pair or person belongs in the list while former members are hidden. */
function sichtbar(personen: AbgleichPerson[], ausgetretene: boolean): boolean {
  return ausgetretene || personen.some((person) => person.aktiv);
}

export interface Filter {
  suche: string;
  /** Show people who left in every list they are in. */
  ausgetretene: boolean;
}

export function paareIn(
  data: NamiAbgleichData,
  ansicht: 'unterschiede' | 'gleich',
  filter: Filter
): AbgleichPaar[] {
  return data.paare.filter(
    (paar) =>
      zuPruefen(paar) === (ansicht === 'unterschiede') &&
      sichtbar([paar.nami, paar.campflow], filter.ausgetretene) &&
      (passt(paar.nami, filter.suche) || passt(paar.campflow, filter.suche))
  );
}

export function personenIn(
  data: NamiAbgleichData,
  ansicht: 'nur-nami' | 'nur-campflow',
  filter: Filter
): AbgleichPerson[] {
  const personen = ansicht === 'nur-nami' ? data.nurNami : data.nurCampflow;
  return personen.filter(
    (person) => sichtbar([person], filter.ausgetretene) && passt(person, filter.suche)
  );
}

export function anzahl(
  data: NamiAbgleichData,
  ansicht: NamiAbgleichAnsicht,
  filter: Filter
): number {
  return ansicht === 'unterschiede' || ansicht === 'gleich'
    ? paareIn(data, ansicht, filter).length
    : personenIn(data, ansicht, filter).length;
}

/** The kind of difference that puts a pair into the list; a pair belongs to the first one that fits. */
export type Abweichung = 'unsicher' | 'person' | 'mitgliedschaft' | 'kontakt' | 'nichtGeladen';

const FELD_ABWEICHUNG: Record<AbgleichFeld['feld'], Abweichung> = {
  vorname: 'person',
  nachname: 'person',
  geburtsdatum: 'person',
  geschlecht: 'person',
  mitgliedsnummer: 'mitgliedschaft',
  status: 'mitgliedschaft',
  eintritt: 'mitgliedschaft',
  austritt: 'mitgliedschaft',
  stufe: 'mitgliedschaft',
  email: 'kontakt',
  telefon: 'kontakt',
  strasse: 'kontakt',
  plz: 'kontakt',
  ort: 'kontakt',
};

export const ABWEICHUNG_LABEL: Record<Abweichung, string> = {
  unsicher: 'Vielleicht nicht dieselbe Person',
  person: 'Name oder Geburtsdatum weichen ab',
  mitgliedschaft: 'Mitgliedschaft weicht ab',
  kontakt: 'Adresse, E-Mail oder Telefon weichen ab',
  nichtGeladen: 'Angaben aus NaMi fehlen',
};

const ABWEICHUNG_ORDER: Abweichung[] = [
  'unsicher',
  'person',
  'mitgliedschaft',
  'kontakt',
  'nichtGeladen',
];

/** The kind of difference a pair is listed under. */
export function abweichungVon(paar: AbgleichPaar): Abweichung {
  if (unsicher(paar.verbindung)) return 'unsicher';
  const differing = paar.felder.filter((feld) => feld.gleich === false);
  return (
    ABWEICHUNG_ORDER.find((art) => differing.some((feld) => FELD_ABWEICHUNG[feld.feld] === art)) ??
    'nichtGeladen'
  );
}

/** Pairs to check, grouped by the kind of difference; the order of the pairs stays within a group. */
export function nachAbweichung(
  paare: AbgleichPaar[]
): { art: Abweichung; label: string; paare: AbgleichPaar[] }[] {
  return ABWEICHUNG_ORDER.map((art) => ({
    art,
    label: ABWEICHUNG_LABEL[art],
    paare: paare.filter((paar) => abweichungVon(paar) === art),
  })).filter((gruppe) => gruppe.paare.length > 0);
}
