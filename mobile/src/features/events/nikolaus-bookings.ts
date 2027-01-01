import type { StaffBooking } from 'api/lib/nikolaus-api';
import { request } from '../../connection/api';
import type { Load, Row, Section } from '../model';
import { count, day, join } from './labels';

export const nikolausRoot = '/api/intern/nikolaus';

interface BookingOverview {
  slots: { key: string; date: string; time: string; endTime: string; capacity: number; taken: number }[];
  bookings: StaffBooking[];
  lockedDays: string[];
}

interface Status {
  staffActive: boolean;
  maintenance: boolean;
}

const bookingStatuses: Record<StaffBooking['status'], string> = {
  pending: 'Reserviert', confirmed: 'Bestätigt', cancelled: 'Abgesagt', expired: 'Abgelaufen',
};

export function nikolausStatus(): Promise<Status> {
  return request<Status>(`${nikolausRoot}/status`);
}

export function detailRow(title: string, value: string): Row[] {
  return value.trim() ? [{ title, detail: value }] : [];
}

function bookingDetail(booking: StaffBooking, configured: boolean): Section {
  return {
    title: booking.familyName,
    description: join([
      day(booking.slotKey.slice(0, 10)), `${booking.slotKey.slice(11, 16)} Uhr`,
      bookingStatuses[booking.status], configured ? '' : 'Termin klären',
    ]),
    rows: [
      ...detailRow('Adresse', [booking.street, [booking.postalCode, booking.city].filter(Boolean).join(' ')].filter(Boolean).join('\n')),
      ...detailRow('Telefon', booking.phone),
      ...detailRow('E-Mail', booking.email),
      { title: count(booking.childrenCount, 'Kind', 'Kinder'), subtitle: booking.withKrampus ? 'Mit Krampus' : 'Ohne Krampus' },
      ...detailRow('Hinweise zur Adresse', booking.addressNotes),
      ...detailRow('Versteck', booking.hidingPlace),
      ...detailRow('Anmerkungen der Familie', booking.notes),
    ],
  };
}

function bookingRow(booking: StaffBooking, configured: boolean): Row {
  return {
    title: booking.familyName,
    subtitle: join([
      booking.slotKey.slice(11, 16),
      bookingStatuses[booking.status],
      configured ? '' : 'Termin klären',
    ]),
    open: async () => bookingDetail(booking, configured),
  };
}

function dayBookings(date: string, overview: BookingOverview): Section {
  const slots = overview.slots.filter((slot) => slot.date === date);
  const known = new Set(slots.map((slot) => slot.key));
  const bookings = overview.bookings.filter(({ slotKey }) => slotKey.startsWith(`${date}T`));
  return {
    title: day(date),
    description: overview.lockedDays.includes(date) ? 'Besuchstag gesperrt' : undefined,
    rows: [
      ...bookings.filter((booking) => !known.has(booking.slotKey)).map((booking) => bookingRow(booking, false)),
      ...slots.map((slot) => ({
        title: `${slot.time} – ${slot.endTime} Uhr`,
        subtitle: `${slot.taken} von ${slot.capacity} Plätzen belegt`,
        open: async () => ({
          title: `${day(date)}, ${slot.time} Uhr`,
          rows: bookings.filter((booking) => booking.slotKey === slot.key).map((booking) => bookingRow(booking, true)),
          empty: 'Keine Anmeldungen für diesen Termin',
        }),
      })),
    ],
    empty: 'Keine Termine',
  };
}

function loadBookings(): Promise<BookingOverview> {
  return request<BookingOverview>(`${nikolausRoot}/bookings`);
}

export async function nikolaus(): Promise<Section> {
  const data = await loadBookings();
  const dates = [...new Set([
    ...data.slots.map(({ date }) => date),
    ...data.bookings.map(({ slotKey }) => slotKey.slice(0, 10)),
  ])].sort();
  return {
    rows: dates.map((date) => ({
      title: day(date),
      subtitle: join([
        count(data.bookings.filter((booking) => booking.status === 'confirmed' &&
          booking.slotKey.startsWith(`${date}T`)).length, 'bestätigter Besuch', 'bestätigte Besuche'),
        data.lockedDays.includes(date) ? 'Gesperrt' : '',
      ]),
      open: async () => dayBookings(date, await loadBookings()),
    })),
    empty: 'Keine Nikolaustermine',
  };
}

export function visitDays(load: (date: string) => Load): Load {
  return async () => {
    const { slots } = await loadBookings();
    const dates = [...new Set(slots.map(({ date }) => date))].sort();
    return {
      rows: dates.map((date) => ({ title: day(date), open: load(date) })),
      empty: 'Keine Besuchstage eingerichtet',
    };
  };
}
