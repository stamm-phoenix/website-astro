import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions';
import { findNikolausSlot, isBookingClosed } from '../lib/nikolaus-config';
import { getDayLock } from '../lib/nikolaus-day-lock';
import { isSlotInPast, rescheduleBooking } from '../lib/nikolaus-bookings';
import { sendBookingChangedMail } from '../lib/nikolaus-mails';
import {
  dayPlanned,
  deadlinePassed,
  bookingResponse,
  withBookingConflictHandling,
  canChangeBooking,
  isErrorResponse,
  loadAuthorizedBooking,
} from '../lib/nikolaus-api';
import { errorResponse } from '../lib/response-utils';
import { getSiteUrl } from '../lib/site-url';

async function handleRescheduleNikolausBooking(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  const result = await loadAuthorizedBooking(request, true);
  if (isErrorResponse(result)) return result;

  const { booking, slot: currentSlot, config, token, body } = result;
  if (!currentSlot || !canChangeBooking(booking, config)) {
    return deadlinePassed(config);
  }
  // The own day is planned and locked: changes go through the team
  const ownDay = booking.slotKey.slice(0, 10);
  if (await getDayLock(ownDay)) return dayPlanned();

  if (!config.publicActive) {
    return errorResponse(
      403,
      'INACTIVE',
      'Umbuchungen sind derzeit nicht möglich. Bitte wenden Sie sich an kontakt@stamm-phoenix.de.'
    );
  }

  const target = typeof body.slot === 'string' ? findNikolausSlot(body.slot, config) : undefined;
  if (!target || isSlotInPast(target) || target.key === currentSlot.key) {
    return errorResponse(
      400,
      'INVALID_SLOT',
      'Bitte wählen Sie einen anderen gültigen Termin aus.'
    );
  }
  if (isBookingClosed(target.date)) {
    return errorResponse(
      409,
      'BOOKING_CLOSED',
      'Die Anmeldung für diesen Tag ist geschlossen. In dringenden Fällen schreiben Sie uns bitte an kontakt@stamm-phoenix.de.'
    );
  }

  const moved = await rescheduleBooking(booking, target, new Date(), { enforceDeadline: true });
  if (!moved.ok && moved.reason === 'DAY_LOCKED') {
    // Locked in the meantime: the own day, or the day chosen
    if (await getDayLock(ownDay)) return dayPlanned();
    return errorResponse(
      409,
      'BOOKING_CLOSED',
      'Die Anmeldung für diesen Tag ist geschlossen. In dringenden Fällen schreiben Sie uns bitte an kontakt@stamm-phoenix.de.'
    );
  }
  if (!moved.ok) {
    return moved.reason === 'SLOT_FULL'
      ? errorResponse(
          409,
          'SLOT_FULL',
          'Dieser Termin ist leider inzwischen ausgebucht. Ihr bisheriger Termin bleibt bestehen – bitte wählen Sie einen anderen.'
        )
      : errorResponse(
          409,
          'ALREADY_CHANGED',
          'Ihr Termin wurde in der Zwischenzeit bereits geändert. Bitte laden Sie die Seite neu.'
        );
  }

  try {
    await sendBookingChangedMail(
      { ...moved.booking, token, slot: target, config, siteUrl: getSiteUrl(request) },
      currentSlot
    );
  } catch (error: unknown) {
    context.warn('Sending Nikolaus booking rescheduled mail failed', error);
  }

  return bookingResponse(moved.booking, config);
}

export const RescheduleNikolausBookingEndpoint = withBookingConflictHandling(
  handleRescheduleNikolausBooking
);

export default RescheduleNikolausBookingEndpoint;

app.http('nikolausManageReschedule', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'nikolaus/manage/reschedule',
  handler: RescheduleNikolausBookingEndpoint,
});
