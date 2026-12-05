import { STATUS_LABEL, isActiveBooking } from './nikolausAdmin';
import type { NikolausBookingDetails } from './nikolausConfig';
import {
  FORM_FIELD_LABELS,
  describeDetailChanges,
  mergeDetailsForm,
  staffDetailsForm,
} from './nikolausStaffDetails';
import type { NikolausDetailsForm, StaffNikolausBooking } from './types/nikolaus';

/** What the dialog „Angaben ändern“ does after a save that was refused as stale or got no answer. */
export type CatchUpOutcome =
  /** Nothing more to do here; the message says why. */
  | { kind: 'stop'; error: string }
  /** An earlier save without an answer was written after all: close, the mails may be missing. */
  | { kind: 'savedAfterAll' }
  /** Someone else saved exactly this input; nothing of this leader was saved or sent. */
  | { kind: 'alreadyAsEntered'; error: string }
  /** Someone else saved other changes: the leader's input on top of them, to be saved again. */
  | { kind: 'merged'; form: NikolausDetailsForm; error: string | null; notice: string | null };

export interface CatchUpInput {
  /** The booking the failed save was based on. */
  current: StaffNikolausBooking;
  /** The booking as loaded now; `undefined` if it no longer exists. */
  fresh: StaffNikolausBooking | undefined;
  form: NikolausDetailsForm;
  /** The validated input as the server stores it (trimmed). */
  sent: NikolausBookingDetails | null;
  /** This save got no answer (time limit, server error, connection). */
  noAnswerNow: boolean;
  /** This or an earlier save of the open dialog got no answer, so it may have been written. */
  noAnswerBefore: boolean;
}

function names(fields: (keyof NikolausDetailsForm)[]): string {
  return fields.map((field) => FORM_FIELD_LABELS[field]).join(', ');
}

/**
 * Decides after a failed save, so that a leader is never told „nothing saved“ when it was, nor
 * the reverse, and neither the other side's change nor the input here gets lost.
 */
export function decideCatchUp(input: CatchUpInput): CatchUpOutcome {
  const { current, fresh, form, sent, noAnswerNow, noAnswerBefore } = input;
  if (!fresh) {
    return {
      kind: 'stop',
      error: 'Diese Anmeldung gibt es nicht mehr. Deine Änderungen wurden nicht gespeichert.',
    };
  }
  if (!isActiveBooking(fresh)) {
    return {
      kind: 'stop',
      error: `Der Termin ist inzwischen „${STATUS_LABEL[fresh.status]}“. Deine Änderungen wurden nicht gespeichert.`,
    };
  }
  if (noAnswerNow && fresh.etag === current.etag) {
    // Not written yet; a request past the time limit may still land on the server
    return {
      kind: 'stop',
      error:
        'Bisher ist nichts gespeichert. Deine Eingaben sind noch da. Prüfe deine Verbindung und tippe noch einmal auf „Speichern und benachrichtigen“. Kam die Änderung inzwischen doch an, wird nichts doppelt gespeichert.',
    };
  }
  // Compared as the server stores them, so a trailing space does not count
  if (sent && describeDetailChanges(fresh, sent).length === 0) {
    if (noAnswerBefore) return { kind: 'savedAfterAll' };
    return {
      kind: 'alreadyAsEntered',
      error:
        'Die Angaben stehen schon so drin, wie du sie eingetragen hast: Die Familie oder jemand aus dem Team hat sie inzwischen genauso geändert. Von dir wurde nichts gespeichert und keine E-Mail verschickt.',
    };
  }
  const merged = mergeDetailsForm(staffDetailsForm(current), form, staffDetailsForm(fresh));
  const text =
    (merged.changedMeanwhile.length > 0
      ? `Die Familie oder jemand aus dem Team hat inzwischen geändert: ${names(merged.changedMeanwhile)}. Das ist übernommen, deine Änderungen sind noch da.`
      : 'Der Termin wurde inzwischen geändert. Deine Änderungen sind noch da.') +
    (merged.overlapping.length > 0
      ? ` Bei ${names(merged.overlapping)} steht deine Eingabe statt der neuen Angabe – prüfe das.`
      : '') +
    ' Speichere dann noch einmal.';
  // A field both sides changed needs a look before saving; otherwise it is a plain result
  const check = merged.overlapping.length > 0;
  return {
    kind: 'merged',
    form: merged.form,
    error: check ? text : null,
    notice: check ? null : text,
  };
}
