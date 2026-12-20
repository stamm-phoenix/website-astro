import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions';
import { isAltchaConfigured, verifyAltchaPayload } from '../lib/altcha';
import { getErrorStatus, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { bookedSlot, findNikolausSlot } from '../lib/nikolaus-config';
import { getWriteRequestSettings } from '../lib/nikolaus-write-gate';
import { isValidNikolausEmail } from '../lib/nikolaus-validation';
import {
  LINK_RESEND_COOLDOWN_MINUTES,
  canResendLink,
  findActiveBookingByEmail,
  restorePreviousToken,
  rotateToken,
} from '../lib/nikolaus-bookings';
import { sendManageLinkMail } from '../lib/nikolaus-mails';
import { getPublicStatus, withNikolausWriteHandling } from '../lib/nikolaus-api';
import { errorResponse } from '../lib/response-utils';
import { getSiteUrl } from '../lib/site-url';
import { reserveNikolausMailQuota } from '../lib/nikolaus-mail-quota';

/**
 * Sends a new management link to the address of an active booking. The previous
 * link stops working. The answer is the same whether a booking exists or not.
 * Requires a solved ALTCHA challenge.
 */
export async function ResendNikolausLinkEndpoint(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  const body = await readJsonBody(request);
  if (!body || !isValidNikolausEmail(body.email)) {
    return errorResponse(
      400,
      'VALIDATION_FAILED',
      'Bitte geben Sie eine gültige E-Mail-Adresse an.'
    );
  }

  const sent: HttpResponseInit = {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: { status: 'sent', cooldownMinutes: LINK_RESEND_COOLDOWN_MINUTES },
  };

  // Honeypot: bots fill in the hidden "website" field. Pretend success, send nothing.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    context.warn('Nikolaus link request rejected by honeypot');
    return sent;
  }

  if (!isAltchaConfigured()) {
    context.error('Nikolaus link request unavailable: ALTCHA secret missing');
    return {
      ...errorResponse(
        503,
        'UNAVAILABLE',
        'Der Linkversand ist gerade nicht verfügbar. Bitte versuchen Sie es später erneut oder schreiben Sie uns an kontakt@stamm-phoenix.de.'
      ),
      headers: NO_STORE_HEADERS,
    };
  }
  if (!(await verifyAltchaPayload(body.altcha))) {
    return {
      ...errorResponse(
        403,
        'CAPTCHA_FAILED',
        'Die Prüfung, ob Sie ein Mensch sind, ist abgelaufen oder fehlgeschlagen. Bitte versuchen Sie es noch einmal.'
      ),
      headers: NO_STORE_HEADERS,
    };
  }

  // Admission is independent of whether the address has a booking.
  let mailPermit;
  try {
    mailPermit = await reserveNikolausMailQuota(context, Date.now(), 'resend');
  } catch {
    context.error('Nikolaus mail admission unavailable');
    return {
      ...errorResponse(
        503,
        'MAIL_UNAVAILABLE',
        'Der Mailversand ist derzeit nicht verfügbar. Bitte später erneut versuchen.'
      ),
      headers: NO_STORE_HEADERS,
    };
  }
  if (!mailPermit)
    return {
      ...errorResponse(
        429,
        'MAIL_QUOTA',
        'Der Linkversand ist vorübergehend begrenzt. Bitte später erneut versuchen.'
      ),
      headers: NO_STORE_HEADERS,
    };

  const booking = await findActiveBookingByEmail(body.email);
  const config = await getWriteRequestSettings(request);
  if (!booking) return sent;
  // Also for a slot the Steuerung removed: exactly then the family needs its link
  const slot = bookedSlot(booking.slotKey, config);
  const slotRemoved = !findNikolausSlot(booking.slotKey, config);

  if (!canResendLink(booking)) {
    context.warn(`Nikolaus link request for booking ${booking.id} skipped due to cooldown`);
    return sent;
  }

  let token: string | undefined;
  try {
    token = await rotateToken(booking);
  } catch (error: unknown) {
    // Another request reserved the cooldown or changed the booking. Reveal nothing.
    if (getErrorStatus(error) === 412 || getErrorStatus(error) === 404) return sent;
    throw error;
  }
  if (!token) return sent;
  try {
    await sendManageLinkMail(
      {
        ...booking,
        token,
        slot,
        slotRemoved,
        config,
        siteUrl: getSiteUrl(request),
        mailPermit,
      },
      getPublicStatus(booking) === 'pending' ? booking.reservedUntil : undefined
    );
  } catch (error: unknown) {
    context.error('Sending Nikolaus management link failed', error);
    // Keep the previous link working and allow an immediate retry
    try {
      await restorePreviousToken(booking, token);
    } catch (restoreError: unknown) {
      context.error(`Restoring Nikolaus link for booking ${booking.id} failed`, restoreError);
    }
    return errorResponse(
      502,
      'MAIL_FAILED',
      'Die E-Mail konnte leider nicht versendet werden. Bitte versuchen Sie es später erneut.'
    );
  }

  return sent;
}

const defaultHandler = withNikolausWriteHandling(ResendNikolausLinkEndpoint);
export default defaultHandler;

app.http('nikolausManageResendLink', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'nikolaus/manage/resend-link',
  handler: defaultHandler,
});
