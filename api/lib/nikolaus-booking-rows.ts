import type { ExpressionBuilder, Selectable } from 'kysely';
import type { BookingTable, Database, GeoResult } from './db-schema';
import { parseStringList, toVersion } from './db';
import { EXPIRY_GRACE_MS } from './nikolaus-settings-conflicts';
import type { NikolausBookingDetails } from './nikolaus-validation';
import type { GeocodeResult } from './geocoding';
import { geocodeAddress } from './geocoding';

/**
 * A Nikolaus booking as the rest of the code sees it, and how it maps to and from the columns of
 * `nikolaus.booking` (`nikolaus-bookings.ts` reads and writes the rows).
 */

export type NikolausBookingStatus = 'Ausstehend' | 'Bestaetigt' | 'Storniert' | 'Abgelaufen';

/** Location of the address as shown to staff and families. */
export interface NikolausGeoFields {
  Breitengrad: string;
  Laengengrad: string;
  GeoGenauigkeit: string;
}

export interface NikolausBooking extends NikolausBookingDetails {
  id: string;
  /** Version of the row as loaded, for conditional updates. */
  etag: string;
  slotKey: string;
  status: NikolausBookingStatus;
  geo: NikolausGeoFields;
  /** Tags for the internal planning; never shown to the family. */
  internalTags: string[];
  /** Stufen whose suggestion from the Stufen-Abgleich was rejected. */
  rejectedStufen: string[];
  tokenHash: string;
  reservedUntil: Date | undefined;
  confirmedAt: Date | undefined;
  changedAt: Date | undefined;
  linkSentAt: Date | undefined;
}

type BookingRow = Selectable<BookingTable>;

/** The geocoding columns of a booking. */
export interface GeoColumns {
  geo_result: GeoResult;
  latitude: number | null;
  longitude: number | null;
}

const GEO_PRECISION_LABELS: Record<GeoResult, string> = {
  address: 'Adresse',
  street: 'Straße',
  area: 'Ort',
  not_found: 'nicht gefunden',
  unavailable: 'nicht ermittelt',
};

export function geoColumns(result: GeocodeResult): GeoColumns {
  if (result.found && result.precision && result.lat !== undefined && result.lon !== undefined) {
    return {
      geo_result: result.precision,
      latitude: Number(result.lat.toFixed(6)),
      longitude: Number(result.lon.toFixed(6)),
    };
  }
  return {
    geo_result: result.unavailable ? 'unavailable' : 'not_found',
    latitude: null,
    longitude: null,
  };
}

/** Locates the address of the details; for `nikolaus-booking-details.ts`. */
export async function locate(details: NikolausBookingDetails): Promise<GeoColumns> {
  return geoColumns(await geocodeAddress(details.street, details.postalCode, details.city));
}

/** The columns of the family's details. */
export interface DetailColumns {
  family_name: string;
  email: string;
  phone: string;
  street: string;
  postal_code: string;
  city: string;
  address_notes: string;
  children_count: number;
  with_krampus: boolean;
  hiding_place: string;
  notes: string;
}

export function detailColumns(details: NikolausBookingDetails): DetailColumns {
  return {
    family_name: details.familyName,
    email: details.email,
    phone: details.phone,
    street: details.street,
    postal_code: details.postalCode,
    city: details.city,
    address_notes: details.addressNotes,
    children_count: details.childrenCount,
    with_krampus: details.withKrampus,
    hiding_place: details.hidingPlace,
    notes: details.notes,
  };
}

/** The slot columns; the visit date is derived from the slot. */
export function slotColumns(slotKey: string): { slot_key: string; visit_date: string } {
  return { slot_key: slotKey, visit_date: slotKey.slice(0, 10) };
}

export function mapBooking(row: BookingRow): NikolausBooking {
  return {
    id: String(row.id),
    etag: toVersion(row.version),
    familyName: row.family_name,
    email: row.email,
    phone: row.phone,
    street: row.street,
    postalCode: row.postal_code,
    city: row.city,
    addressNotes: row.address_notes,
    childrenCount: row.children_count,
    withKrampus: row.with_krampus,
    hidingPlace: row.hiding_place,
    notes: row.notes,
    geo: {
      Breitengrad: row.latitude === null ? '' : Number(row.latitude).toFixed(6),
      Laengengrad: row.longitude === null ? '' : Number(row.longitude).toFixed(6),
      GeoGenauigkeit: GEO_PRECISION_LABELS[row.geo_result],
    },
    internalTags: parseStringList(row.internal_tags),
    rejectedStufen: parseStringList(row.rejected_stufen),
    slotKey: row.slot_key,
    status: row.status as NikolausBookingStatus,
    tokenHash: row.token_hash,
    reservedUntil: row.reserved_until ?? undefined,
    confirmedAt: row.confirmed_at ?? undefined,
    changedAt: row.changed_at ?? undefined,
    linkSentAt: row.link_sent_at ?? undefined,
  };
}

/** Rounds up to the next full minute, so a stored reservation is never shorter than promised. */
export function ceilToMinute(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
}

/** Whether a booking currently occupies its slot. */
export function isBlocking(booking: NikolausBooking, now: Date = new Date()): boolean {
  if (booking.status === 'Bestaetigt') return true;
  if (booking.status !== 'Ausstehend' || !booking.reservedUntil) return false;
  return booking.reservedUntil.getTime() + EXPIRY_GRACE_MS > now.getTime();
}

/** The SQL form of `isBlocking`. */
export function blockingAt(now: Date) {
  const cutoff = new Date(now.getTime() - EXPIRY_GRACE_MS);
  return (eb: ExpressionBuilder<Database, 'nikolaus.booking'>) =>
    eb.or([
      eb('status', '=', 'Bestaetigt'),
      eb.and([eb('status', '=', 'Ausstehend'), eb('reserved_until', '>', cutoff)]),
    ]);
}

