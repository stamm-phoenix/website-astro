import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { NikolausBooking } from './nikolaus-booking-rows';
import { findBookingByToken, isBeforeChangeDeadline } from './nikolaus-bookings';
import type { NikolausConfig, NikolausSettings, NikolausSlotDefinition } from './nikolaus-config';
import type { NikolausBookingDetails } from './nikolaus-validation';
import {
  bookedSlot,
  dateToLocalParts,
  findNikolausSlot,
  getChangeDeadline,
} from './nikolaus-config';
import { ChangeDeadlinePassedError } from './nikolaus-change-deadline';
import { getNikolausSettings } from './nikolaus-settings';
import { getDayLock } from './nikolaus-day-lock';
import { publicHandler } from './handler';
import {
  NO_STORE_HEADERS,
  errorResponse,
  getErrorStatus,
  maintenanceResponse,
  readJsonBody,
} from './response-utils';
import { NikolausMaintenanceError, runWithNikolausWriteGate } from './nikolaus-write-gate';

export type PublicBookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'expired';

export interface PublicBookingInfo extends NikolausBookingDetails {
  etag: string;
  status: PublicBookingStatus;
  /** Stored location of the address, if it could be found. */
  location: { lat: number; lon: number; approximate: boolean } | null;
  slot: {
    key: string;
    date: string;
    time: string;
    endTime: string;
  } | null;
  /** The Steuerung no longer offers this time; the team arranges a new one with the family. */
  slotRemoved: boolean;
  reservedUntil: string | null;
  /** Latest point in time for online changes and cancellations. */
  changeDeadline: string | null;
  changeDeadlineHours: number;
  /** Whether details, slot and cancellation can currently be changed online. */
  canChange: boolean;
  /** The team has planned the day and locked it: changes only through the team. */
  dayPlanned: boolean;
}

export function getPublicStatus(
  booking: NikolausBooking,
  now: Date = new Date()
): PublicBookingStatus {
  switch (booking.status) {
    case 'Bestaetigt':
      return 'confirmed';
    case 'Storniert':
      return 'cancelled';
    case 'Abgelaufen':
      return 'expired';
    default:
      return booking.reservedUntil && booking.reservedUntil.getTime() > now.getTime()
        ? 'pending'
        : 'expired';
  }
}

/** Whether the booking is active and still before the online change deadline. */
export function canChangeBooking(
  booking: NikolausBooking,
  config: NikolausConfig,
  now: Date = new Date()
): boolean {
  const status = getPublicStatus(booking, now);
  return (
    (status === 'pending' || status === 'confirmed') &&
    findNikolausSlot(booking.slotKey, config) !== undefined &&
    isBeforeChangeDeadline(booking, config, now)
  );
}

export function toLocation(booking: NikolausBooking): PublicBookingInfo['location'] {
  const lat = Number.parseFloat(booking.geo.Breitengrad);
  const lon = Number.parseFloat(booking.geo.Laengengrad);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, approximate: booking.geo.GeoGenauigkeit === 'Ort' };
}

export function toPublicBookingInfo(
  booking: NikolausBooking,
  config: NikolausConfig,
  dayPlanned = false
): PublicBookingInfo {
  const slot = findNikolausSlot(booking.slotKey, config);
  // A slot the Steuerung removed from today on: the family still sees its time, and that the
  // team will get in touch to arrange a new one. Only for active bookings: nobody calls about
  // a cancelled or expired one.
  const status = getPublicStatus(booking);
  const slotRemoved =
    (status === 'pending' || status === 'confirmed') &&
    !slot &&
    booking.slotKey.slice(0, 10) >= dateToLocalParts(new Date()).date;
  const shown = slot ?? (slotRemoved ? bookedSlot(booking.slotKey, config) : undefined);
  return {
    etag: booking.etag,
    status,
    familyName: booking.familyName,
    email: booking.email,
    phone: booking.phone,
    street: booking.street,
    postalCode: booking.postalCode,
    city: booking.city,
    addressNotes: booking.addressNotes,
    childrenCount: booking.childrenCount,
    withKrampus: booking.withKrampus,
    hidingPlace: booking.hidingPlace,
    notes: booking.notes,
    location: toLocation(booking),
    slot: shown
      ? { key: shown.key, date: shown.date, time: shown.time, endTime: shown.endTime }
      : null,
    slotRemoved,
    reservedUntil: booking.reservedUntil?.toISOString() ?? null,
    changeDeadline: slot ? getChangeDeadline(slot.key, config).toISOString() : null,
    changeDeadlineHours: config.changeDeadlineHours,
    canChange: canChangeBooking(booking, config) && !dayPlanned,
    dayPlanned,
  };
}

/** A booking as seen in the Leitendenbereich. */
export interface StaffBooking extends NikolausBookingDetails {
  etag: string;
  id: string;
  slotKey: string;
  status: PublicBookingStatus;
  location: PublicBookingInfo['location'];
  reservedUntil: string | null;
  confirmedAt: string | null;
  changedAt: string | null;
  internalTags: string[];
}

export function toStaffBooking(booking: NikolausBooking, now: Date): StaffBooking {
  return {
    id: booking.id,
    etag: booking.etag,
    slotKey: booking.slotKey,
    status: getPublicStatus(booking, now),
    familyName: booking.familyName,
    email: booking.email,
    phone: booking.phone,
    street: booking.street,
    postalCode: booking.postalCode,
    city: booking.city,
    addressNotes: booking.addressNotes,
    childrenCount: booking.childrenCount,
    withKrampus: booking.withKrampus,
    hidingPlace: booking.hidingPlace,
    notes: booking.notes,
    location: toLocation(booking),
    reservedUntil: booking.reservedUntil?.toISOString() ?? null,
    confirmedAt: booking.confirmedAt?.toISOString() ?? null,
    changedAt: booking.changedAt?.toISOString() ?? null,
    internalTags: booking.internalTags,
  };
}

export async function bookingResponse(
  booking: NikolausBooking,
  config: NikolausConfig
): Promise<HttpResponseInit> {
  const dayPlanned = (await getDayLock(booking.slotKey.slice(0, 10))) !== null;
  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: toPublicBookingInfo(booking, config, dayPlanned),
  };
}

export function deadlinePassed(config: NikolausConfig): HttpResponseInit {
  return errorResponse(
    403,
    'DEADLINE_PASSED',
    `Ihr Termin kann ab ${config.changeDeadlineHours} Stunden vor Beginn nicht mehr online geändert oder abgesagt werden, da unsere Teams ihre Touren dann bereits planen. Bitte wenden Sie sich an kontakt@stamm-phoenix.de.`
  );
}

/** The day is planned and locked by the team; same code as a passed deadline for the page. */
export function dayPlanned(): HttpResponseInit {
  return errorResponse(
    403,
    'DEADLINE_PASSED',
    'Die Touren für diesen Tag sind fertig geplant. Ihr Termin kann deshalb nicht mehr online geändert oder abgesagt werden. Bitte wenden Sie sich an kontakt@stamm-phoenix.de.'
  );
}

/** The online booking is switched off in the Steuerung. */
export const BOOKING_INACTIVE = errorResponse(
  404,
  'INACTIVE',
  'Die Anmeldung zum Nikolausdienst ist derzeit geschlossen.'
);

const INVALID_LINK = errorResponse(
  404,
  'INVALID_LINK',
  'Dieser Link ist ungültig. Bitte prüfen Sie, ob Sie die vollständige Adresse aus der E-Mail verwendet haben. War Ihr Nikolausbesuch schon, haben wir Ihre Angaben inzwischen gelöscht – dann funktioniert der Link absichtlich nicht mehr.'
);

export interface AuthorizedBooking {
  booking: NikolausBooking;
  slot: NikolausSlotDefinition | undefined;
  config: NikolausSettings;
  token: string;
  body: Record<string, unknown>;
}

/**
 * Reads the JSON body and loads the booking belonging to its `token`.
 * Unknown and malformed tokens get the same answer, so bookings cannot be probed.
 */
export async function loadAuthorizedBooking(
  request: HttpRequest,
  requireVersion = false
): Promise<AuthorizedBooking | HttpResponseInit> {
  const body = await readJsonBody(request);
  const token = body?.token;
  if (!body || typeof token !== 'string' || token.length < 20 || token.length > 200) {
    return INVALID_LINK;
  }

  const booking = await findBookingByToken(token);
  if (!booking) {
    return INVALID_LINK;
  }

  if (
    requireVersion &&
    (typeof body.etag !== 'string' || !body.etag || body.etag === '*' || body.etag !== booking.etag)
  ) {
    return BOOKING_CONFLICT;
  }

  const config = await getNikolausSettings();
  return { booking, slot: findNikolausSlot(booking.slotKey, config), config, token, body };
}

export function isErrorResponse(
  value: AuthorizedBooking | HttpResponseInit
): value is HttpResponseInit {
  return !('booking' in value);
}

export const BOOKING_CONFLICT = errorResponse(
  409,
  'ALREADY_CHANGED',
  'Ihr Termin wurde inzwischen geändert. Bitte laden Sie die Buchung neu und prüfen Sie die aktuellen Angaben.'
);

/** Prevents storage of token-protected responses, including handled and unexpected errors. */
export function withNikolausNoStore(
  handler: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>
): (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit> {
  const handled = publicHandler(handler);
  return async (request, context) => {
    const response = await handled(request, context);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return { ...response, headers: Object.fromEntries(headers.entries()) };
  };
}

/** Converts a lost compare-and-set race into an actionable public response. */
export function withBookingConflictHandling(
  handler: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>
): (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit> {
  return withNikolausWriteHandling(async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error: unknown) {
      // The deadline passed between the early check and the write under the lock
      if (error instanceof ChangeDeadlinePassedError) return deadlinePassed(error.config);
      if (getErrorStatus(error) === 412 || getErrorStatus(error) === 404) return BOOKING_CONFLICT;
      throw error;
    }
  });
}

/** Stops the mutation while the maintenance mode is on. */
export function withNikolausWriteHandling(
  handler: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>
): (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit> {
  return withNikolausNoStore(async (request, context) => {
    try {
      return await runWithNikolausWriteGate(() => handler(request, context));
    } catch (error: unknown) {
      if (error instanceof NikolausMaintenanceError) {
        return maintenanceResponse(error);
      }
      throw error;
    }
  });
}
