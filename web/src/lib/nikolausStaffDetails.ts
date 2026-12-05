// Changes of a booking's details by the Nikolaus team, shared with the API, which checks the
// same rules and writes the same changes into the mail to the family.
import type { NikolausBookingDetails } from './nikolausConfig';
import type { NikolausDetailsForm } from './types/nikolaus';
import type { NikolausDetailsResult } from './types/nikolausStaff';
import type { Notice } from './status';
import { ApiError } from './apiError';
import { addressChanged, emailChanged } from '../../../api/lib/nikolaus-details-model';
import { dateToLocalParts } from './nikolausConfig';

export {
  addressChanged,
  describeDetailChanges,
  emailChanged,
  toStaffDetailsErrors,
} from '../../../api/lib/nikolaus-details-model';
export type { NikolausDetailChange } from '../../../api/lib/nikolaus-details-model';

type FormField = keyof NikolausDetailsForm;

const FORM_FIELDS: FormField[] = [
  'familyName',
  'email',
  'phone',
  'street',
  'postalCode',
  'city',
  'addressNotes',
  'childrenCount',
  'withKrampus',
  'hidingPlace',
  'notes',
];

/** Labels of the form fields, for the fields someone else changed meanwhile. */
export const FORM_FIELD_LABELS: Record<FormField, string> = {
  familyName: 'Familienname',
  email: 'E-Mail',
  phone: 'Telefon',
  street: 'Straße',
  postalCode: 'PLZ',
  city: 'Ort',
  addressNotes: 'Hinweise zur Adresse',
  childrenCount: 'Kinder',
  withKrampus: 'Krampus',
  hidingPlace: 'Ablageort',
  notes: 'Bemerkungen',
};

/** The form filled with the saved details of a booking. */
export function staffDetailsForm(details: NikolausBookingDetails): NikolausDetailsForm {
  return {
    familyName: details.familyName,
    email: details.email,
    phone: details.phone,
    street: details.street,
    postalCode: details.postalCode,
    city: details.city,
    addressNotes: details.addressNotes,
    childrenCount: details.childrenCount,
    withKrampus: details.withKrampus ? 'ja' : 'nein',
    hidingPlace: details.hidingPlace,
    notes: details.notes,
  };
}

/** Compares as the inputs show them: a number input may hold a number or its text. */
export function sameFormValue(
  a: NikolausDetailsForm[FormField],
  b: NikolausDetailsForm[FormField]
): boolean {
  return String(a ?? '') === String(b ?? '');
}

/** The fields whose value in `form` differs from `base`. */
export function editedFields(base: NikolausDetailsForm, form: NikolausDetailsForm): FormField[] {
  return FORM_FIELDS.filter((field) => !sameFormValue(base[field], form[field]));
}

export interface MergedDetailsForm {
  /** The current details with the leader's own edits on top. */
  form: NikolausDetailsForm;
  /** Fields someone else changed since the dialog opened. */
  changedMeanwhile: FormField[];
  /** Of those, the ones the leader had edited too: the leader's value was kept, check them. */
  overlapping: FormField[];
}

/**
 * Puts the leader's edits on top of details someone else saved meanwhile (e.g. the family on its
 * management page), so neither side's changes get lost: untouched fields take the new values,
 * edited fields keep the leader's input and are reported when the other side changed them too.
 */
export function mergeDetailsForm(
  base: NikolausDetailsForm,
  form: NikolausDetailsForm,
  current: NikolausDetailsForm
): MergedDetailsForm {
  const edited = new Set(editedFields(base, form));
  const changedMeanwhile = editedFields(base, current);
  const merged = { ...current };
  for (const field of edited) {
    (merged as Record<FormField, unknown>)[field] = form[field];
  }
  return {
    form: merged,
    changedMeanwhile,
    overlapping: changedMeanwhile.filter(
      (field) => edited.has(field) && !sameFormValue(form[field], current[field])
    ),
  };
}

/**
 * The result of a saved change for the popup: whether the family was told, and what the leader
 * still has to do (inform the family, check an address the map did not find, check the route).
 */
export function detailsNotice(result: NikolausDetailsResult): Notice {
  const name = `Familie ${result.booking.familyName}`;
  const moved = addressChanged(result.previous, result.booking);
  const parts: string[] = [];
  let kind: Notice['kind'] = 'success';
  if (result.mailUnknown) {
    kind = 'warning';
    parts.push(
      `Angaben von ${name} geändert. Ob die Familie die E-Mail bekommen hat, ist unklar, weil die Antwort nicht angekommen ist. Bitte informiere sie selbst.`
    );
    if (emailChanged(result.previous, result.booking)) {
      parts.push(
        'Hat sie keine E-Mail mit dem neuen Link bekommen, wende dich an admin@stamm-phoenix.de.'
      );
    }
  } else if (result.mailSent) {
    parts.push(`Angaben von ${name} geändert, E-Mail gesendet.`);
  } else {
    kind = 'warning';
    parts.push(
      `Angaben von ${name} geändert – die E-Mail konnte aber nicht gesendet werden. Bitte informiere die Familie selbst.`
    );
    // The new address has the only working link, and that mail is missing
    if (result.linkMissing) {
      parts.push(
        result.linkRequestOpen
          ? 'Sie hat noch keinen Link zu ihrem Termin. Sie kann ihn auf der Nikolaus-Seite unter „Schon gebucht?“ mit ihrer neuen E-Mail-Adresse anfordern.'
          : 'Sie hat noch keinen Link zu ihrem Termin. Melde dich bei admin@stamm-phoenix.de, damit sie einen bekommt.'
      );
    }
  }
  if (result.noticeSent === false) {
    kind = 'warning';
    parts.push(
      `Der Hinweis an die bisherige Adresse ${result.previous.email} konnte nicht gesendet werden.`
    );
  }
  if (moved && !result.booking.location) {
    kind = 'warning';
    parts.push('Die neue Adresse wurde auf der Karte nicht gefunden. Prüfe sie.');
  } else if (moved && result.booking.location?.approximate) {
    kind = 'warning';
    parts.push('Die neue Adresse ist auf der Karte nur ungefähr gefunden worden. Prüfe sie.');
  }
  if (moved) parts.push('Prüfe die Route in der Dispo.');
  return { text: parts.join(' '), kind };
}

/** Whether the visit day is over; the API then refuses changes of the details. */
export function isVisitDayOver(slotKey: string, now: Date = new Date()): boolean {
  return slotKey.slice(0, 10) < dateToLocalParts(now).date;
}

/**
 * What a failed save means: `conflict` someone saved meanwhile, `refused` the server answered
 * before writing anything (input, login, closed booking, maintenance), `unknown` there was no
 * clear answer (time limit, server error, connection) and the change may be written or not.
 */
export function classifySaveError(error: unknown): 'conflict' | 'refused' | 'unknown' {
  if (!(error instanceof ApiError)) return 'unknown';
  if (error.status === 409) return 'conflict';
  if (error.status >= 400 && error.status < 500) return 'refused';
  // The maintenance gate answers before the handler runs
  if (error.code === 'MAINTENANCE') return 'refused';
  return 'unknown';
}
