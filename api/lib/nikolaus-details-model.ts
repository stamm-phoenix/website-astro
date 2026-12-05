/**
 * Changes of a booking's details made by the Nikolaus team: what changed (for the dialog and the
 * mail to the family) and the field messages in the wording of the Leitendenbereich. Shared with
 * the web frontend; must stay free of zod and of Node or browser APIs.
 */
import { NIKOLAUS_CHILDREN_RANGE, NIKOLAUS_MAX_LENGTH } from './nikolaus-validation';
import type { NikolausBookingDetails, NikolausDetailsField } from './nikolaus-validation';

/** One changed entry, with the values as the family reads them. */
export interface NikolausDetailChange {
  label: string;
  before: string;
  after: string;
}

/** Messages for invalid fields, worded for leaders instead of the family. */
export const STAFF_DETAILS_ERRORS: Record<NikolausDetailsField, string> = {
  familyName: 'Bitte den Familiennamen angeben.',
  email: 'Bitte eine gültige E-Mail-Adresse angeben.',
  phone: 'Bitte eine gültige Telefonnummer angeben (z. B. 0171 1234567).',
  street: 'Bitte Straße und Hausnummer angeben.',
  postalCode: 'Bitte eine PLZ mit 5 Ziffern angeben.',
  city: 'Bitte den Ort angeben.',
  addressNotes: `Höchstens ${NIKOLAUS_MAX_LENGTH.addressNotes} Zeichen.`,
  childrenCount: `Bitte die Anzahl der Kinder angeben (${NIKOLAUS_CHILDREN_RANGE.min} bis ${NIKOLAUS_CHILDREN_RANGE.max}).`,
  withKrampus: 'Bitte angeben, ob der Krampus mit reinkommen darf.',
  hidingPlace: 'Bitte den Ablageort angeben.',
  notes: `Höchstens ${NIKOLAUS_MAX_LENGTH.notes} Zeichen.`,
};

/** Replaces the family's messages of the shared validation with the ones for leaders. */
export function toStaffDetailsErrors(
  errors: Partial<Record<NikolausDetailsField, string>>
): Partial<Record<NikolausDetailsField, string>> {
  const result: Partial<Record<NikolausDetailsField, string>> = {};
  for (const [field, message] of Object.entries(errors) as [NikolausDetailsField, string][]) {
    if (message) result[field] = STAFF_DETAILS_ERRORS[field] ?? message;
  }
  return result;
}

function address(details: NikolausBookingDetails): string {
  return `${details.street}, ${details.postalCode} ${details.city}`;
}

function krampus(details: NikolausBookingDetails): string {
  return details.withKrampus ? 'darf mit reinkommen' : 'bleibt draußen';
}

/** The entries in the order of the booking form; street, postal code and city are one. */
const ENTRIES: { label: string; value: (details: NikolausBookingDetails) => string }[] = [
  { label: 'Familie', value: (d) => d.familyName },
  { label: 'E-Mail', value: (d) => d.email },
  { label: 'Telefon', value: (d) => d.phone },
  { label: 'Adresse', value: address },
  { label: 'Hinweise zur Adresse', value: (d) => d.addressNotes },
  { label: 'Kinder', value: (d) => String(d.childrenCount) },
  { label: 'Krampus', value: krampus },
  { label: 'Ablageort', value: (d) => d.hidingPlace },
  { label: 'Bemerkungen', value: (d) => d.notes },
];

/** The entries whose value differs; empty if nothing changed. */
export function describeDetailChanges(
  before: NikolausBookingDetails,
  after: NikolausBookingDetails
): NikolausDetailChange[] {
  return ENTRIES.flatMap(({ label, value }) => {
    const old = value(before);
    const next = value(after);
    return old === next ? [] : [{ label, before: old, after: next }];
  });
}

/** Whether the address moved, so the location and the planned route have to be checked. */
export function addressChanged(
  before: NikolausBookingDetails,
  after: NikolausBookingDetails
): boolean {
  return (
    before.street !== after.street ||
    before.postalCode !== after.postalCode ||
    before.city !== after.city
  );
}

/** Whether the e-mail address changed (not only its upper/lower case). */
export function emailChanged(
  before: NikolausBookingDetails,
  after: NikolausBookingDetails
): boolean {
  return before.email.trim().toLowerCase() !== after.email.trim().toLowerCase();
}
