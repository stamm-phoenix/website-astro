import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ClientPrincipal } from '../lib/staff-auth';
import { getPrincipalFirstName } from '../lib/staff-auth';
import { getBooking, isSlotInPast, rescheduleBooking } from '../lib/nikolaus-bookings';
import { findNikolausSlot } from '../lib/nikolaus-config';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { getPublicStatus } from '../lib/nikolaus-api';
import { sendStaffRescheduleMail } from '../lib/nikolaus-mails';
import { ValidationError } from '../lib/validation/errors';
import { sanitizeRichTextWithLength } from '../lib/validation/rich-text';
import { CONFLICT, NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { staffHandler } from '../lib/handler';
import { nikolausGate } from '../lib/nikolaus-staff';

const MAX_MESSAGE_LENGTH = 5000;

/**
 * POST: moves a booking to another free slot on behalf of the team and informs the family.
 *
 * Unlike families, staff may move bookings after the change deadline and while the booking
 * form is inactive. The capacity check and the kept token come from `rescheduleBooking`.
 */
export const NikolausRescheduleEndpoint = staffHandler(
  'nikolaus-verlegen',
  async (request: HttpRequest, context: InvocationContext, principal: ClientPrincipal) => {
    const id = request.params.id ?? '';
    if (!/^\d+$/.test(id)) return NOT_FOUND;

    const body = await readJsonBody(request);
    const rawMessage = typeof body?.message === 'string' ? body.message : '';
    const message = sanitizeRichTextWithLength(rawMessage);
    if (message.textLength > MAX_MESSAGE_LENGTH) {
      throw new ValidationError({
        message: `Die Erklärung darf höchstens ${MAX_MESSAGE_LENGTH} Zeichen lang sein.`,
      });
    }

    const booking = await getBooking(id);
    if (!booking) return NOT_FOUND;
    // The view was loaded before someone else moved or changed this booking
    if (
      booking.slotKey !== body?.fromSlot ||
      !body?.etag ||
      body.etag === '*' ||
      booking.etag !== body.etag
    )
      return CONFLICT;

    const status = getPublicStatus(booking);
    if (status !== 'pending' && status !== 'confirmed') {
      return errorResponse(
        400,
        'NOT_ACTIVE',
        'Nur bestätigte oder ausstehende Buchungen können verlegt werden.'
      );
    }

    // The old slot may no longer be configured (e.g. a removed day); such bookings must be movable
    const config = await getNikolausSettings();
    const previousSlot = findNikolausSlot(booking.slotKey, config);
    const target =
      typeof body?.toSlot === 'string' ? findNikolausSlot(body.toSlot, config) : undefined;
    if (!target || target.key === booking.slotKey || isSlotInPast(target)) {
      return errorResponse(400, 'INVALID_SLOT', 'Bitte einen anderen, freien Termin auswählen.');
    }

    const moved = await rescheduleBooking(booking, target);
    if (!moved.ok && moved.reason === 'DAY_LOCKED') {
      return errorResponse(
        409,
        'DAY_LOCKED',
        'Der bisherige oder der neue Tag ist gesperrt, weil er fertig geplant ist. Die Buchung bleibt auf ihrem bisherigen Termin. Entsperre den Tag in der Dispo, wenn du sie doch verlegen musst.'
      );
    }
    if (!moved.ok) {
      return moved.reason === 'SLOT_FULL'
        ? errorResponse(
            409,
            'SLOT_FULL',
            'Dieser Termin ist inzwischen belegt. Die Buchung bleibt auf ihrem bisherigen Termin.'
          )
        : CONFLICT;
    }
    context.log(
      `[nikolaus] booking ${booking.id} moved from ${booking.slotKey} to ${target.key} by ${principal.userDetails}`
    );

    let mailSent = true;
    try {
      await sendStaffRescheduleMail({
        to: booking.email,
        familyName: booking.familyName,
        previousSlot: previousSlot ?? booking.slotKey,
        slot: target,
        messageHtml: message.textLength > 0 ? message.html : undefined,
        senderName: getPrincipalFirstName(principal),
      });
    } catch (error: unknown) {
      // The booking is moved anyway; the team has to inform the family themselves
      mailSent = false;
      context.warn('Sending Nikolaus reschedule mail failed', error);
    }

    return ok({ id: moved.booking.id, mailSent });
  },
  { gate: nikolausGate }
);

export default NikolausRescheduleEndpoint;

app.http('internNikolausReschedule', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/bookings/{id}/reschedule',
  handler: NikolausRescheduleEndpoint,
});
