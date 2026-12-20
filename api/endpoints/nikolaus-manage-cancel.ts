import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { getBooking, isBeforeChangeDeadline } from '../lib/nikolaus-bookings';
import { cancelBooking } from '../lib/nikolaus-booking-changes';
import { DayLockedError, getDayLock } from '../lib/nikolaus-day-lock';
import {
  dayPlanned,
  deadlinePassed,
  bookingResponse,
  withBookingConflictHandling,
  getPublicStatus,
  isErrorResponse,
  loadAuthorizedBooking,
} from '../lib/nikolaus-api';

async function handleCancelNikolausBooking(request: HttpRequest): Promise<HttpResponseInit> {
  const result = await loadAuthorizedBooking(request, true);
  if (isErrorResponse(result)) return result;

  const { booking, config } = result;
  const status = getPublicStatus(booking);

  if (status !== 'pending' && status !== 'confirmed') {
    return bookingResponse(booking, config);
  }

  if (!isBeforeChangeDeadline(booking, config)) {
    return deadlinePassed(config);
  }
  // A locked day is planned: changes go through the team
  if (await getDayLock(booking.slotKey.slice(0, 10))) return dayPlanned();

  try {
    await cancelBooking(booking, new Date(), { enforceDeadline: true });
  } catch (error: unknown) {
    // Locked in the meantime
    if (error instanceof DayLockedError) return dayPlanned();
    throw error;
  }
  return bookingResponse(
    (await getBooking(booking.id)) ?? { ...booking, status: 'Storniert' },
    config
  );
}

export const CancelNikolausBookingEndpoint = withBookingConflictHandling(
  handleCancelNikolausBooking
);

export default CancelNikolausBookingEndpoint;

app.http('nikolausManageCancel', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'nikolaus/manage/cancel',
  handler: CancelNikolausBookingEndpoint,
});
