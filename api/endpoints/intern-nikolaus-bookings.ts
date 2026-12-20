import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { getAllBookings } from '../lib/nikolaus-bookings';
import { isBlocking } from '../lib/nikolaus-booking-rows';
import { getLockedDays } from '../lib/nikolaus-day-lock';
import { getNikolausSlots } from '../lib/nikolaus-config';
import { toStaffBooking } from '../lib/nikolaus-api';
import { isNikolausStaffError, readAsNikolausStaff } from '../lib/nikolaus-staff';
import { NO_STORE_HEADERS } from '../lib/response-utils';
import { publicHandler } from '../lib/handler';

interface StaffSlotOverview {
  key: string;
  date: string;
  time: string;
  endTime: string;
  capacity: number;
  /** Bookings currently occupying a place (confirmed or pending within the hold time). */
  taken: number;
}

/** Read-only overview of all Nikolaus bookings for the Leitendenbereich. */
export async function GetInternNikolausBookingsEndpoint(
  request: HttpRequest
): Promise<HttpResponseInit> {
  const now = new Date();
  const access = await readAsNikolausStaff(request, () =>
    Promise.all([getAllBookings(), getLockedDays()])
  );
  if (isNikolausStaffError(access)) return access;
  const {
    config,
    data: [bookings, locked],
  } = access;

  const taken = new Map<string, number>();
  for (const booking of bookings.filter((b) => isBlocking(b, now))) {
    taken.set(booking.slotKey, (taken.get(booking.slotKey) ?? 0) + 1);
  }

  const slots: StaffSlotOverview[] = getNikolausSlots(config).map((slot) => ({
    key: slot.key,
    date: slot.date,
    time: slot.time,
    endTime: slot.endTime,
    capacity: slot.capacity,
    taken: taken.get(slot.key) ?? 0,
  }));

  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: {
      slots,
      bookings: bookings.map((booking) => toStaffBooking(booking, now)),
      // Planned days take no new bookings until they are unlocked in the Dispo
      lockedDays: [...locked].sort(),
    },
  };
}

const defaultHandler = publicHandler(GetInternNikolausBookingsEndpoint);
export default defaultHandler;

// Leitendenbereich: only reachable for logged-in members of our tenant
// (see staticwebapp.config.json and lib/staff-auth.ts)
app.http('internNikolausBookings', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/bookings',
  handler: defaultHandler,
});
