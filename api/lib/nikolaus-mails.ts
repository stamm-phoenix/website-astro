import { escapeHtml, sendMail as sendGraphMail } from './mail';
import {
  consumeNikolausMailPermit,
  NikolausMailQuotaError,
  reserveNikolausMailQuota,
} from './nikolaus-mail-quota';
import type { NikolausMailPermit } from './nikolaus-mail-quota';
import {
  mailLayout as layout,
  mailButton as button,
  mailMessageBlock as messageBlock,
} from './mail-template';
import type { NikolausConfig, NikolausSlotDefinition } from './nikolaus-config';
import type { NikolausBookingDetails } from './nikolaus-validation';
import { NIKOLAUS_TIME_ZONE, formatNikolausDate, getChangeDeadline } from './nikolaus-config';

export interface BookingMailData extends NikolausBookingDetails {
  token: string;
  slot: NikolausSlotDefinition;
  /** The settings at the time of the mail (change deadline). */
  config: NikolausConfig;
  /** Origin of the site the booking was made on, see `getSiteUrl`. */
  siteUrl: string;
  /** A pre-admitted creation/resend; other mails reserve before delivery. */
  mailPermit?: NikolausMailPermit;
  /** The Steuerung no longer offers the slot; the team arranges a new one with the family. */
  slotRemoved?: boolean;
}

/** Sends a Nikolaus mail within the mail quota; test addresses (`.invalid`) are skipped. */
export async function sendNikolausMail(
  to: string,
  subject: string,
  html: string,
  reserved?: NikolausMailPermit
): Promise<void> {
  // `.invalid` never exists (RFC 2606): the test families of the previews would only bounce
  // into the Nikolaus mailbox
  if (/\.invalid$/i.test(to.trim())) return;
  const permit = reserved ?? (await reserveNikolausMailQuota());
  if (!permit || !consumeNikolausMailPermit(permit)) throw new NikolausMailQuotaError();
  await sendGraphMail(to, subject, html);
}

export const CONTACT_MAIL = 'kontakt@stamm-phoenix.de';

/** Builds the Nikolaus management link from the site origin and booking token. */
export function getManageUrl(siteUrl: string, token: string): string {
  const params = new URLSearchParams({ token });
  return `${siteUrl}/nikolaus/termin#${params.toString()}`;
}

/** Formats a configured visit date and its start and end times for a family email. */
export function formatSlot(slot: NikolausSlotDefinition): string {
  return `${formatNikolausDate(slot.date)}, ${slot.time}–${slot.endTime} Uhr`;
}

/** Formats a visit timestamp in the configured Nikolaus time zone. */
export function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: NIKOLAUS_TIME_ZONE,
  }).format(date);
}

/** Formats the last permitted member change time for a Nikolaus visit. */
function formatDeadline(slot: NikolausSlotDefinition, config: NikolausConfig): string {
  return `${formatDateTime(getChangeDeadline(slot.key, config))} Uhr`;
}

/** Renders one summary table row whose caller supplies escaped labels and formatted HTML. */
function row(label: string, value: string): string {
  return `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top;white-space:nowrap;">${label}</td><td style="padding:4px 0;vertical-align:top;">${value}</td></tr>`;
}

/** Escapes text and keeps line breaks of multi-line fields. */
function multiline(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, '<br />');
}

/** Renders the escaped family, address and visit details shared by booking emails. */
function summary(data: BookingMailData): string {
  return detailsSummary(data, formatSlot(data.slot));
}

/** The details table of the booking emails, for a slot already formatted as text. */
export function detailsSummary(data: NikolausBookingDetails, slotText: string): string {
  return `<table style="border-collapse:collapse;margin:16px 0;font-size:14px;vertical-align:top;">
      ${row('Termin', `<strong>${escapeHtml(slotText)}</strong>`)}
      ${row('Familie', escapeHtml(data.familyName))}
      ${row('Adresse', `${escapeHtml(data.street)}<br />${escapeHtml(`${data.postalCode} ${data.city}`)}`)}
      ${data.addressNotes ? row('Hinweise zur Adresse', multiline(data.addressNotes)) : ''}
      ${row('Telefon', escapeHtml(data.phone))}
      ${row('Kinder', String(data.childrenCount))}
      ${row('Krampus', data.withKrampus ? 'darf mit reinkommen' : 'bleibt draußen')}
      ${row('Ablageort', multiline(data.hidingPlace))}
      ${data.notes ? row('Bemerkungen', multiline(data.notes)) : ''}
    </table>`;
}

/** The deadline hint, or for a removed slot that the team will arrange a new time. */
function slotHint(data: BookingMailData): string {
  return data.slotRemoved
    ? `<p><strong>Diese Uhrzeit können wir leider nicht mehr anbieten.</strong> Wir melden uns bei Ihnen,
      um einen neuen Termin abzustimmen. Fragen gern an <a href="mailto:${CONTACT_MAIL}" style="color:#003056;">${CONTACT_MAIL}</a>.</p>`
    : deadlineHint(data.slot, data.config);
}

/** Explains member changes, cancellation and day-of-visit tracking in the booking email. */
function deadlineHint(slot: NikolausSlotDefinition, config: NikolausConfig): string {
  return `<p>Über denselben Link können Sie Ihre Angaben ändern, auf einen anderen freien Termin umbuchen
      oder absagen – bis <strong>${escapeHtml(formatDeadline(slot, config))}</strong>
      (${config.changeDeadlineHours} Stunden vor Ihrem Termin). Danach planen unsere Teams ihre Touren;
      Änderungen sind dann nur noch per E-Mail an <a href="mailto:${CONTACT_MAIL}" style="color:#003056;">${CONTACT_MAIL}</a> möglich.</p>
    <p>Am Besuchstag sehen Sie über denselben Link, wie viele Besuche der Nikolaus noch vor Ihnen hat
      und wann er voraussichtlich bei Ihnen ist.</p>`;
}

/** Sends the booking confirmation link and the duration of the temporary slot hold. */
export async function sendConfirmationRequestMail(
  data: BookingMailData,
  holdMinutes: number
): Promise<void> {
  const url = getManageUrl(data.siteUrl, data.token);
  const hours = holdMinutes / 60;
  const holdHours =
    holdMinutes % 60 === 0
      ? `${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`
      : `${holdMinutes} ${holdMinutes === 1 ? 'Minute' : 'Minuten'}`;
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Bitte bestätigen Sie Ihren Nikolaus-Termin</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>vielen Dank für Ihre Anmeldung zum Nikolausdienst! Ihr Termin ist für Sie reserviert, wird aber
      <strong>erst gültig, wenn Sie ihn über den folgenden Link bestätigen</strong>.</p>
    ${summary(data)}
    ${button(url, 'Termin jetzt bestätigen')}
    <p>Bitte bestätigen Sie innerhalb von <strong>${holdHours}</strong>, sonst verfällt die Reservierung und der Termin wird wieder freigegeben.</p>
    ${deadlineHint(data.slot, data.config)}
  `);
  await sendNikolausMail(
    data.email,
    'Bitte bestätigen: Ihr Termin mit dem Nikolaus',
    html,
    data.mailPermit
  );
}

/** Sends the confirmed visit summary and its reusable management link. */
export async function sendBookingConfirmedMail(data: BookingMailData): Promise<void> {
  const url = getManageUrl(data.siteUrl, data.token);
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihr Nikolaus-Termin ist bestätigt</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>Ihr Termin ist jetzt verbindlich gebucht. Der Nikolaus freut sich auf Ihren Besuch!</p>
    ${summary(data)}
    <p>Bitte legen Sie die Zettel für das Goldene Buch und ggf. Geschenke vor dem Termin draußen bereit.
      Es kann zu Verspätungen von bis zu 30 Minuten kommen.</p>
    ${slotHint(data)}
    ${button(url, 'Termin verwalten')}
  `);
  await sendNikolausMail(data.email, 'Bestätigt: Ihr Termin mit dem Nikolaus', html);
}

/**
 * Informs about changed booking details or a new slot.
 * @param previousSlot The old slot if the booking was rescheduled.
 */
export async function sendBookingChangedMail(
  data: BookingMailData,
  previousSlot?: NikolausSlotDefinition
): Promise<void> {
  const url = getManageUrl(data.siteUrl, data.token);
  const intro = previousSlot
    ? `<p>Ihr Termin wurde erfolgreich verlegt – statt <s>${escapeHtml(formatSlot(previousSlot))}</s>
        kommt der Nikolaus jetzt am <strong>${escapeHtml(formatSlot(data.slot))}</strong>.</p>`
    : '<p>Ihre Angaben zum Nikolaus-Termin wurden geändert. Hier ist der aktuelle Stand:</p>';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihr Nikolaus-Termin wurde geändert</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    ${intro}
    ${summary(data)}
    ${deadlineHint(data.slot, data.config)}
    ${button(url, 'Termin verwalten')}
  `);
  await sendNikolausMail(data.email, 'Geändert: Ihr Termin mit dem Nikolaus', html);
}

/**
 * Tells the previous address that booking mails now go to another address.
 * @param byTeam The Nikolaus team changed the address, not the family itself.
 * @param linkReplaced The booking got a new link, so the one in the earlier mails is gone.
 */
export async function sendEmailChangedNotice(
  previousEmail: string,
  newEmail: string,
  familyName: string,
  byTeam = false,
  linkReplaced = false
): Promise<void> {
  const changed = byTeam
    ? 'unser Team hat bei Ihrem Nikolaus-Termin die E-Mail-Adresse'
    : 'bei Ihrem Nikolaus-Termin wurde die E-Mail-Adresse';
  const check = byTeam
    ? 'Falls das nicht mit Ihnen abgesprochen war'
    : 'Falls Sie diese Änderung nicht vorgenommen haben';
  // The team often corrects a mistyped address: then this mailbox may not be the family's, so
  // it does not learn the new address
  const to = byTeam ? '' : ` auf <strong>${escapeHtml(newEmail)}</strong>`;
  const linkGone = linkReplaced
    ? ', der Link aus unseren bisherigen E-Mails funktioniert nicht mehr'
    : '';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">E-Mail-Adresse geändert</h1>
    <p>Hallo Familie ${escapeHtml(familyName)},</p>
    <p>${changed}${to} geändert.
      Alle weiteren Nachrichten zu diesem Termin gehen an die neue Adresse${linkGone}.</p>
    <p>${check}, melden Sie sich bitte unter
      <a href="mailto:${CONTACT_MAIL}" style="color:#003056;">${CONTACT_MAIL}</a>.</p>
  `);
  await sendNikolausMail(
    previousEmail,
    'Hinweis: E-Mail-Adresse Ihres Nikolaus-Termins geändert',
    html
  );
}

/**
 * Sends a new management link, e.g. after the previous mail got lost.
 * @param reservedUntil Set for unconfirmed bookings, which still need to be confirmed.
 */
export async function sendManageLinkMail(
  data: BookingMailData,
  reservedUntil?: Date
): Promise<void> {
  const url = getManageUrl(data.siteUrl, data.token);
  const confirmHint = reservedUntil
    ? `<p><strong>Ihr Termin ist noch nicht bestätigt.</strong> Bitte bestätigen Sie ihn über den Link bis
        ${escapeHtml(formatDateTime(reservedUntil))} Uhr, sonst verfällt die Reservierung.</p>`
    : '';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihr Link zur Terminverwaltung</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>Sie haben einen neuen Link zu Ihrem Nikolaus-Termin angefordert. Hier ist Ihr aktueller Stand:</p>
    ${summary(data)}
    ${confirmHint}
    ${button(url, reservedUntil ? 'Termin bestätigen' : 'Termin verwalten')}
    <p><strong>Wichtig:</strong> Links aus früheren E-Mails zu diesem Termin funktionieren ab sofort nicht mehr.</p>
    ${slotHint(data)}
    <p style="font-size:12px;color:#6b7280;">Sie haben keinen neuen Link angefordert? Dann können Sie diese E-Mail ignorieren –
      Ihr Termin bleibt unverändert, nutzen Sie einfach den Link aus dieser E-Mail.</p>
  `);
  await sendNikolausMail(data.email, 'Ihr Link zum Nikolaus-Termin', html, data.mailPermit);
}

export interface StaffMessageMailData {
  to: string;
  familyName: string;
  /** Slot of the booking, or its slot key if the slot is no longer configured. */
  slot: NikolausSlotDefinition | string;
  subject: string;
  /** Message body, already sanitized to plain formatting tags. */
  messageHtml: string;
  /** First name of the staff member writing the message. */
  senderName: string;
}

/** Signature of mails written by a staff member, plus the hint that replies reach the team. */
export function staffSignature(senderName: string): string {
  return `<p>Viele Grüße<br />${escapeHtml(senderName)} – für das Team vom Nikolausdienst</p>
    <p style="font-size:13px;color:#6b7280;">Sie können einfach auf diese E-Mail antworten, Ihre Antwort landet direkt bei unserem Team.</p>`;
}

/** A personal message from the Nikolaus team to a family; replies go to the Nikolaus mailbox. */
export async function sendStaffMessageMail(data: StaffMessageMailData): Promise<void> {
  const slot = typeof data.slot === 'string' ? formatSlotKey(data.slot) : formatSlot(data.slot);
  const about = slot
    ? `zu Ihrem Nikolaus-Termin am <strong>${escapeHtml(slot)}</strong>`
    : 'zu Ihrem Nikolaus-Termin';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Nachricht zu Ihrem Nikolaus-Termin</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>${about} haben wir eine Nachricht für Sie:</p>
    ${messageBlock(data.messageHtml)}
    ${staffSignature(data.senderName)}
  `);
  const subject = /^nikolausdienst\s*:/i.test(data.subject)
    ? data.subject
    : `Nikolausdienst: ${data.subject}`;
  await sendNikolausMail(data.to, subject, html);
}

export interface StaffRescheduleMailData {
  to: string;
  familyName: string;
  /** Old slot, or only its key if that slot is no longer configured. */
  previousSlot: NikolausSlotDefinition | string;
  slot: NikolausSlotDefinition;
  /** Optional explanation, already sanitized to plain formatting tags. */
  messageHtml?: string;
  senderName: string;
}

/** Formats a slot key like `2026-12-06T19:30` whose slot definition no longer exists. */
export function formatSlotKey(key: string): string {
  const [date, time] = key.split('T');
  return time ? `${formatNikolausDate(date)}, ${time} Uhr` : key;
}

/**
 * Tells a family that the team moved their appointment. The booking keeps its token, so the
 * management link from earlier mails still works; the mail refers to it instead of a new one.
 */
export async function sendStaffRescheduleMail(data: StaffRescheduleMailData): Promise<void> {
  const previous =
    typeof data.previousSlot === 'string'
      ? formatSlotKey(data.previousSlot)
      : formatSlot(data.previousSlot);
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihr Nikolaus-Termin hat sich geändert</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>Ihr Nikolaus-Termin wurde verlegt: Statt <s>${escapeHtml(previous)}</s>
      kommt der Nikolaus jetzt am <strong>${escapeHtml(formatSlot(data.slot))}</strong>.</p>
    ${data.messageHtml ? messageBlock(data.messageHtml) : ''}
    <p>Bei Fragen zum neuen Termin melden Sie sich gern bei uns.
      Über den Link aus Ihrer bisherigen E-Mail können Sie Ihren Termin weiterhin verwalten.</p>
    ${staffSignature(data.senderName)}
  `);
  await sendNikolausMail(data.to, 'Nikolausdienst: Ihr neuer Termin', html);
}

export interface StaffCancellationMailData {
  to: string;
  familyName: string;
  /** Slot of the booking, or its slot key if the slot is no longer configured. */
  slot: NikolausSlotDefinition | string;
  /** Optional explanation, already sanitized to plain formatting tags. */
  messageHtml?: string;
  senderName: string;
  /** Origin of the site the cancellation was made on, see `getSiteUrl`. */
  siteUrl: string;
  /** Whether the online booking is open, so the family can book another appointment. */
  publicActive: boolean;
}

/**
 * Tells a family that the team cancelled their appointment. Worded neutrally, since the
 * cancellation may have been agreed with the family. Points to a new booking while the
 * booking form is open.
 */
export async function sendStaffCancellationMail(data: StaffCancellationMailData): Promise<void> {
  const slot = typeof data.slot === 'string' ? formatSlotKey(data.slot) : formatSlot(data.slot);
  const when = slot ? ` am <strong>${escapeHtml(slot)}</strong>` : '';
  const { siteUrl } = data;
  const rebook = data.publicActive
    ? `<p>Möchten Sie einen anderen Termin? Solange noch Termine frei sind, können Sie sich unter
        <a href="${escapeHtml(siteUrl)}/nikolaus" style="color:#003056;">${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}/nikolaus</a>
        neu anmelden.</p>`
    : '';
  const html = layout(`
    <h1 style="font-size:20px;color:#003056;">Ihr Nikolaus-Termin wurde abgesagt</h1>
    <p>Hallo Familie ${escapeHtml(data.familyName)},</p>
    <p>Ihr Nikolaus-Termin${when} wurde abgesagt.</p>
    ${data.messageHtml ? messageBlock(data.messageHtml) : ''}
    ${rebook}
    <p>Bei Fragen melden Sie sich gern bei uns.</p>
    ${staffSignature(data.senderName)}
  `);
  await sendNikolausMail(data.to, 'Nikolausdienst: Ihr Termin wurde abgesagt', html);
}
