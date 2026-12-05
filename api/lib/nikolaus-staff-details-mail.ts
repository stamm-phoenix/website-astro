import { escapeHtml } from './mail';
import {
  mailButton,
  mailLayout as layout,
  mailMessageBlock as messageBlock,
} from './mail-template';
import type { NikolausSlotDefinition } from './nikolaus-config';
import type { NikolausDetailChange } from './nikolaus-details-model';
import {
  detailsSummary,
  formatDateTime,
  formatSlot,
  formatSlotKey,
  sendNikolausMail,
  staffSignature,
} from './nikolaus-mails';
import type { NikolausBookingDetails } from './nikolaus-validation';

export interface StaffDetailsMailData {
  /** The details as saved; the mail goes to their e-mail address. */
  details: NikolausBookingDetails;
  /** Slot of the booking, or its slot key if the slot is no longer configured. */
  slot: NikolausSlotDefinition | string;
  /** What the team changed, in the order of the booking form. */
  changes: NikolausDetailChange[];
  /**
   * The new management link, set when the team changed the e-mail address: the booking got a
   * new token, so only this mail carries a working link.
   */
  manageUrl?: string;
  /**
   * End of the reservation of a booking not yet confirmed. With a new link the mail asks to
   * confirm, because the family may never have received the confirmation request.
   */
  reservedUntil?: Date;
  /** Optional explanation, already sanitized to plain formatting tags. */
  messageHtml?: string;
  /** First name of the staff member who made the change. */
  senderName: string;
}

/** Escapes text and keeps line breaks; an empty value shows as a dash. */
function shown(value: string): string {
  return value ? escapeHtml(value).replace(/\r?\n/g, '<br />') : '–';
}

function changeRows(changes: NikolausDetailChange[]): string {
  const rows = changes
    .map(
      (change) => `<tr>
        <td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top;white-space:nowrap;">${escapeHtml(change.label)}</td>
        <td style="padding:4px 0;vertical-align:top;"><strong>${shown(change.after)}</strong><br />
          <span style="font-size:12px;color:#6b7280;">bisher: ${shown(change.before)}</span></td>
      </tr>`
    )
    .join('');
  return `<table style="border-collapse:collapse;margin:16px 0;font-size:14px;vertical-align:top;">${rows}</table>`;
}

/**
 * Tells a family that the team changed the details of their booking: what changed, with the
 * previous value, and the complete current state. The booking keeps its token, so the link from
 * the earlier mails still works; after a new e-mail address it has a new one, sent in this mail.
 */
export async function sendStaffDetailsChangedMail(data: StaffDetailsMailData): Promise<void> {
  const slotText = typeof data.slot === 'string' ? formatSlotKey(data.slot) : formatSlot(data.slot);
  const link = data.manageUrl
    ? 'Über den folgenden Link sehen Sie Ihren Termin. Links aus früheren E-Mails funktionieren nicht mehr.'
    : 'Der Link zu Ihrem Termin aus unseren bisherigen E-Mails gilt weiter.';
  // Only with the new link: otherwise the family already has its confirmation request
  const reservedUntil = data.manageUrl ? data.reservedUntil : undefined;
  const confirmHint = reservedUntil
    ? `<p><strong>Ihr Termin ist noch nicht bestätigt.</strong> Bitte bestätigen Sie ihn über den Link bis
        ${escapeHtml(formatDateTime(reservedUntil))} Uhr, sonst verfällt die Reservierung.</p>`
    : '';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihre Angaben zum Nikolaus-Termin wurden geändert</h1>
    <p>Hallo Familie ${escapeHtml(data.details.familyName)},</p>
    <p>wir haben bei Ihrem Nikolaus-Termin am <strong>${escapeHtml(slotText)}</strong> Folgendes geändert:</p>
    ${changeRows(data.changes)}
    ${data.messageHtml ? messageBlock(data.messageHtml) : ''}
    <p>Hier ist der vollständige aktuelle Stand:</p>
    ${detailsSummary(data.details, slotText)}
    <p>Stimmt etwas nicht? Dann melden Sie sich bitte bei uns. ${link}</p>
    ${confirmHint}
    ${data.manageUrl ? mailButton(data.manageUrl, reservedUntil ? 'Termin bestätigen' : 'Termin ansehen') : ''}
    ${staffSignature(data.senderName)}
  `);
  await sendNikolausMail(data.details.email, 'Nikolausdienst: Ihre Angaben wurden geändert', html);
}
