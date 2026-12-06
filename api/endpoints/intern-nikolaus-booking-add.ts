import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ClientPrincipal } from '../lib/staff-auth';
import { getPrincipalFirstName } from '../lib/staff-auth';
import { isSlotInPast, updateBooking } from '../lib/nikolaus-bookings';
import { getDb } from '../lib/db';
import { createStaffBooking } from '../lib/nikolaus-staff-booking';
import { findNikolausSlot } from '../lib/nikolaus-config';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { toStaffBooking } from '../lib/nikolaus-api';
import { validateNikolausDetails } from '../lib/nikolaus-validation';
import { STAFF_DETAILS_ERRORS, toStaffDetailsErrors } from '../lib/nikolaus-details-model';
import { getManageUrl } from '../lib/nikolaus-mails';
import { sendStaffBookingMail } from '../lib/nikolaus-staff-booking-mail';
import { sanitizeRichTextWithLength } from '../lib/validation/rich-text';
import { getSiteUrl } from '../lib/site-url';
import { ValidationError } from '../lib/validation/errors';
import { ok } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { staffHandler } from '../lib/handler';
import { nikolausGate } from '../lib/nikolaus-staff';

const MAX_MESSAGE_LENGTH = 5000;

/**
 * POST: enters a booking on behalf of the team, e.g. for a family that called. It is confirmed at
 * once and the family gets a mail that the team entered it, with the link to its booking page. Unlike the online booking it is
 * allowed while the booking form is inactive and after the change deadline, up to the start of
 * the slot; a locked day has to be unlocked in the Dispo first.
 *
 * Body: `{ slotKey, details, message }`, the message to the family is optional. Answers with the new booking and whether the mail went out.
 */
export const NikolausBookingAddEndpoint = staffHandler(
  'nikolaus-eintragen',
  async (request: HttpRequest, context: InvocationContext, principal: ClientPrincipal) => {
    const body = await readJsonBody(request);
    const message = sanitizeRichTextWithLength(
      typeof body?.message === 'string' ? body.message : ''
    );
    const input =
      body?.details && typeof body.details === 'object' && !Array.isArray(body.details)
        ? (body.details as Record<string, unknown>)
        : {};
    const { details, errors } = validateNikolausDetails(input);
    const config = await getNikolausSettings();
    const slot =
      typeof body?.slotKey === 'string' ? findNikolausSlot(body.slotKey, config) : undefined;
    const slotError = !slot || isSlotInPast(slot) ? 'Bitte einen kommenden Termin auswählen.' : '';
    if (!details || slotError || !slot || message.textLength > MAX_MESSAGE_LENGTH) {
      const fields: Record<string, string> = { ...toStaffDetailsErrors(errors) };
      if (slotError) fields.slotKey = slotError;
      if (message.textLength > MAX_MESSAGE_LENGTH) {
        fields.message = `Die Nachricht darf höchstens ${MAX_MESSAGE_LENGTH} Zeichen lang sein.`;
      }
      throw new ValidationError(
        Object.keys(fields).length > 0 ? fields : { familyName: STAFF_DETAILS_ERRORS.familyName }
      );
    }

    const created = await createStaffBooking(details, slot);
    if (!created.ok) {
      if (created.reason === 'EMAIL_EXISTS') {
        throw new ValidationError({
          email: 'Für diese E-Mail-Adresse gibt es schon einen Termin.',
        });
      }
      return created.reason === 'DAY_LOCKED'
        ? errorResponse(
            409,
            'DAY_LOCKED',
            'Der Tag ist gesperrt, weil er fertig geplant ist. Der Termin wurde nicht eingetragen. Entsperre den Tag in der Dispo, trag den Termin ein und sperre ihn danach wieder.'
          )
        : errorResponse(
            409,
            'SLOT_FULL',
            'Zu dieser Uhrzeit ist kein Team mehr frei. Der Termin wurde nicht eingetragen. Wähl eine andere Uhrzeit.'
          );
    }
    const { booking, token } = created;
    context.log(
      `[nikolaus] booking ${booking.id} entered for ${slot.key} by ${principal.userDetails}`
    );

    let mailSent = true;
    try {
      await sendStaffBookingMail({
        details: booking,
        slot,
        config,
        manageUrl: getManageUrl(getSiteUrl(request), token),
        messageHtml: message.textLength > 0 ? message.html : undefined,
        senderName: getPrincipalFirstName(principal),
      });
    } catch (error: unknown) {
      // The booking is entered anyway; the team has to inform the family themselves
      mailSent = false;
      context.warn('Sending Nikolaus staff booking mail failed', error);
      // No link reached the family: it may request one right away instead of after the cooldown
      try {
        await updateBooking(getDb(), booking.id, booking.etag, { link_sent_at: null });
      } catch (resetError: unknown) {
        context.warn('Resetting the link cooldown of a Nikolaus booking failed', resetError);
      }
    }

    return ok({
      booking: toStaffBooking(booking, new Date()),
      mailSent,
      // Families request a link on the Nikolaus page only while the online booking is open
      linkRequestOpen: config.publicActive,
    });
  },
  { gate: nikolausGate }
);

export default NikolausBookingAddEndpoint;

app.http('internNikolausBookingAdd', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/bookings/new',
  handler: NikolausBookingAddEndpoint,
});
