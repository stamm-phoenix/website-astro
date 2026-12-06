import { escapeHtml } from './mail';
import {
  mailButton,
  mailLayout as layout,
  mailMessageBlock as messageBlock,
} from './mail-template';
import type { NikolausConfig, NikolausSlotDefinition } from './nikolaus-config';
import { getChangeDeadline } from './nikolaus-config';
import {
  CONTACT_MAIL,
  detailsSummary,
  formatDateTime,
  formatSlot,
  sendNikolausMail,
  staffSignature,
} from './nikolaus-mails';
import type { NikolausBookingDetails } from './nikolaus-validation';

export interface StaffBookingMailData {
  /** The details as entered; the mail goes to their e-mail address. */
  details: NikolausBookingDetails;
  slot: NikolausSlotDefinition;
  /** The settings at the time of the mail (change deadline). */
  config: NikolausConfig;
  /** Link to the family's page of the booking; only this mail carries it. */
  manageUrl: string;
  /** Optional message from the team, already sanitized to plain formatting tags. */
  messageHtml?: string;
  /** First name of the staff member who entered the booking. */
  senderName: string;
  now?: Date;
}

/** What the family can do on its booking page, depending on the change deadline. */
function pageHint(data: StaffBookingMailData): string {
  const deadline = getChangeDeadline(data.slot.key, data.config);
  const changes =
    deadline.getTime() > (data.now ?? new Date()).getTime()
      ? `Dort können Sie Ihre Angaben bis <strong>${escapeHtml(formatDateTime(deadline))} Uhr</strong>
        ändern${
          // Rebooking online is refused while the online booking is switched off
          data.config.publicActive
            ? ', auf einen anderen freien Termin umbuchen oder absagen.'
            : ` oder absagen. Für einen anderen Termin schreiben Sie uns bitte an
        <a href="mailto:${CONTACT_MAIL}" style="color:#003056;">${CONTACT_MAIL}</a>.`
        }`
      : `Änderungen oder eine Absage sind so kurz vor dem Besuch nur noch per E-Mail an
        <a href="mailto:${CONTACT_MAIL}" style="color:#003056;">${CONTACT_MAIL}</a> möglich.`;
  return `<p>Über den folgenden Link kommen Sie zu Ihrer Terminseite. ${changes}
      Am Besuchstag sehen Sie dort, wie viele Besuche der Nikolaus noch vor Ihnen hat
      und wann er voraussichtlich bei Ihnen ist.</p>`;
}

/**
 * Tells a family that the team entered a booking for them, e.g. after a phone call: it is
 * confirmed, the details are listed for checking, and the mail carries the link to the booking
 * page, which the family has from no other mail.
 */
export async function sendStaffBookingMail(data: StaffBookingMailData): Promise<void> {
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Wir haben einen Nikolaus-Termin für Sie eingetragen</h1>
    <p>Hallo Familie ${escapeHtml(data.details.familyName)},</p>
    <p>unser Team hat für Sie einen Termin beim Nikolausdienst eingetragen. Er ist verbindlich gebucht,
      Sie müssen nichts mehr bestätigen. Der Nikolaus freut sich auf Ihren Besuch!</p>
    ${data.messageHtml ? messageBlock(data.messageHtml) : ''}
    ${detailsSummary(data.details, formatSlot(data.slot))}
    <p>Bitte prüfen Sie die Angaben. Stimmt etwas nicht, antworten Sie einfach auf diese E-Mail.</p>
    <p>Bitte legen Sie die Zettel für das Goldene Buch und ggf. Geschenke vor dem Termin draußen bereit.
      Es kann zu Verspätungen von bis zu 30 Minuten kommen.</p>
    ${pageHint(data)}
    ${mailButton(data.manageUrl, 'Zur Terminseite')}
    ${staffSignature(data.senderName)}
  `);
  await sendNikolausMail(data.details.email, 'Nikolausdienst: Ihr Termin ist eingetragen', html);
}
