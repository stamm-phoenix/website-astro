import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions';
import { updateBooking } from '../lib/nikolaus-bookings';
import { getDb } from '../lib/db';
import { confirmBooking } from '../lib/nikolaus-booking-changes';
import { DayLockedError, getDayLock } from '../lib/nikolaus-day-lock';

import { sendBookingConfirmedMail } from '../lib/nikolaus-mails';
import {
  bookingResponse,
  withBookingConflictHandling,
  getPublicStatus,
  isErrorResponse,
  loadAuthorizedBooking,
} from '../lib/nikolaus-api';
import { errorResponse } from '../lib/response-utils';
import { bookedSlot, dateToLocalParts } from '../lib/nikolaus-config';
import { getSiteUrl } from '../lib/site-url';

/** A locked day is planned and takes no more families. */
function dayClosed(): HttpResponseInit {
  return errorResponse(
    409,
    'BOOKING_CLOSED',
    'Die Anmeldung für diesen Tag ist geschlossen. In dringenden Fällen schreiben Sie uns bitte an kontakt@stamm-phoenix.de.'
  );
}

async function handleConfirmNikolausBooking(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  const result = await loadAuthorizedBooking(request, true);
  if (isErrorResponse(result)) return result;

  const { booking, slot, config, token } = result;
  const status = getPublicStatus(booking);

  if (status === 'confirmed') {
    return bookingResponse(booking, config);
  }

  if (status === 'cancelled') {
    return errorResponse(410, 'CANCELLED', 'Dieser Termin wurde bereits abgesagt.');
  }

  if (!slot && booking.slotKey.slice(0, 10) < dateToLocalParts(new Date()).date) {
    // A slot of a past season that is no longer configured. This is not an expired
    // reservation, so the booking is left untouched for the team to sort out.
    return errorResponse(
      409,
      'SLOT_UNAVAILABLE',
      'Dieser Termin wird derzeit nicht angeboten und kann deshalb nicht bestätigt werden. Bitte wenden Sie sich an kontakt@stamm-phoenix.de.'
    );
  }

  if (status === 'expired') {
    if (booking.status === 'Ausstehend') {
      await updateBooking(getDb(), booking.id, booking.etag, { status: 'Abgelaufen' });
    }
    return errorResponse(
      410,
      'EXPIRED',
      'Die Reservierung ist leider abgelaufen. Bitte melden Sie sich erneut für einen Termin an.'
    );
  }

  // The Steuerung may have removed the slot after the reservation (conflict accepted). The
  // family still confirms; the booking is then listed for the team to move after talking to it.
  const confirmedSlot = slot ?? bookedSlot(booking.slotKey, config);
  // A locked day is planned and takes no more families
  if (await getDayLock(booking.slotKey.slice(0, 10))) return dayClosed();
  let confirmed;
  try {
    confirmed = await confirmBooking(booking);
  } catch (error: unknown) {
    // Locked in the meantime
    if (error instanceof DayLockedError) return dayClosed();
    throw error;
  }

  try {
    await sendBookingConfirmedMail({
      ...confirmed,
      token,
      slot: confirmedSlot,
      slotRemoved: !slot,
      config,
      siteUrl: getSiteUrl(request),
    });
  } catch (error: unknown) {
    // The booking is confirmed anyway, the second mail is only informational
    context.warn('Sending Nikolaus booking confirmed mail failed', error);
  }

  return bookingResponse(confirmed, config);
}

export const ConfirmNikolausBookingEndpoint = withBookingConflictHandling(
  handleConfirmNikolausBooking
);

export default ConfirmNikolausBookingEndpoint;

app.http('nikolausManageConfirm', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'nikolaus/manage/confirm',
  handler: ConfirmNikolausBookingEndpoint,
});
