import { CONFIG } from './config';
import { escapeHtml, sendMail } from './mail';
import { mailButton, mailLayout } from './mail-template';
import { reisePersoenlicherLink } from './reisetagebuch-model';

/**
 * Mails of the guests of the Reisetagebuch: the personal link to the guest, and a note to the
 * owners about a request that waits for them. Both are sent without retries and with a time
 * limit; a failed mail never undoes the stored request or approval.
 */

const FALLBACK = 'Falls der Button nicht funktioniert, kopiere diese Adresse in deinen Browser:';
const TIMEOUT_MS = 10_000;

export interface GastLinkMail {
  name: string;
  titel: string;
  token: string;
  siteUrl: string;
}

export function gastLinkMailContent(data: GastLinkMail): { subject: string; html: string } {
  const vorname = data.name.trim().split(/\s+/)[0] ?? '';
  const html = mailLayout(`
    <h1 style="font-size:20px;color:#003056;">${escapeHtml(data.titel)}</h1>
    <p>Hallo${vorname ? ` ${escapeHtml(vorname)}` : ''},</p>
    <p>du kannst jetzt das Reisetagebuch <strong>${escapeHtml(data.titel)}</strong> des DPSG Stamm Phoenix ansehen.</p>
    ${mailButton(`${data.siteUrl}${reisePersoenlicherLink(data.token)}`, 'Reisetagebuch öffnen', FALLBACK)}
    <p style="font-size:13px;color:#6b7280;">Der Link gehört nur dir. Bitte gib ihn nicht weiter. Hebe diese Mail auf, um das Reisetagebuch später wieder zu öffnen.</p>
  `);
  return { subject: `Reisetagebuch: ${data.titel}`, html };
}

export async function sendeGastLink(to: string, data: GastLinkMail): Promise<void> {
  const { subject, html } = gastLinkMailContent(data);
  await sendMail(to, subject, html, CONFIG.mail.reisetagebuchSender, undefined, {
    retry: false,
    timeoutMs: TIMEOUT_MS,
  });
}

export interface AnfrageMail {
  tagebuchId: number;
  titel: string;
  name: string;
  email: string;
  siteUrl: string;
}

export function anfrageMailContent(data: AnfrageMail): { subject: string; html: string } {
  const url = `${data.siteUrl}/leitendenbereich/reisetagebuch/tagebuch?id=${data.tagebuchId}`;
  const html = mailLayout(`
    <h1 style="font-size:20px;color:#003056;">Neue Anfrage für ${escapeHtml(data.titel)}</h1>
    <p>${escapeHtml(data.name)} (${escapeHtml(data.email)}) möchte das Reisetagebuch <strong>${escapeHtml(data.titel)}</strong> ansehen.</p>
    <p>Unter „Personen“ gibst du die Anfrage frei oder lehnst sie ab.</p>
    ${mailButton(url, 'Anfrage ansehen', FALLBACK)}
  `);
  return { subject: `Anfrage für das Reisetagebuch ${data.titel}`, html };
}

export async function sendeAnfrageAnBesitzer(to: string[], data: AnfrageMail): Promise<void> {
  if (to.length === 0) return;
  const { subject, html } = anfrageMailContent(data);
  await sendMail(to, subject, html, CONFIG.mail.reisetagebuchSender, undefined, {
    retry: false,
    timeoutMs: TIMEOUT_MS,
  });
}
