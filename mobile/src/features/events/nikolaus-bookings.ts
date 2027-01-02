import type { StaffBooking } from 'api/lib/nikolaus-api';
import { request } from '../../connection/api';
import type { Load, Row, Section } from '../model';
import { count, day, join } from './labels';
import { availableSlots, bookingActions, bookingEditor } from './nikolaus-booking-actions';
import type { BookingSlot } from './nikolaus-booking-actions';

export const nikolausRoot = '/api/intern/nikolaus';

interface BookingOverview {
  slots: BookingSlot[];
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

async function bookingDetail(id: string): Promise<Section> {
  const [overview, status] = await Promise.all([loadBookings(), nikolausStatus()]);
  const booking = overview.bookings.find((item) => item.id === id);
  if (!booking) throw new Error('Diese Anmeldung ist nicht mehr verfügbar.');
  const configured = overview.slots.some(({ key }) => key === booking.slotKey);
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
      ...detailRow('Merkmale für die Einteilung', (booking.internalTags ?? []).join(', ')),
    ],
    actions: status.staffActive && !status.maintenance
      ? bookingActions(booking, overview.slots, overview.lockedDays) : undefined,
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
    open: () => bookingDetail(booking.id),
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
          rows: (await loadBookings()).bookings.filter((booking) => booking.slotKey === slot.key)
            .map((booking) => bookingRow(booking, true)),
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
  const [data, status] = await Promise.all([loadBookings(), nikolausStatus()]);
  const choices = availableSlots(data.slots, data.lockedDays, new Date());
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
    actions: status.staffActive && !status.maintenance && choices.length ? [bookingEditor(choices)] : undefined,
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
