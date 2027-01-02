import type { StaffBooking } from 'api/lib/nikolaus-api';
import type { NikolausBookingDetails } from 'api/lib/nikolaus-validation';
import { request } from '../../connection/api';
import type { Action, Field } from '../model';
import { day, plainTextHtml } from './labels';

export interface BookingSlot {
  key: string;
  date: string;
  time: string;
  endTime: string;
  capacity: number;
  taken: number;
}

const root = '/api/intern/nikolaus/bookings';
const messageField: Field = { key: 'message', label: 'Nachricht an die Familie', multiline: true };
const detailFields: { key: keyof NikolausBookingDetails; label: string; required?: boolean; multiline?: boolean }[] = [
  { key: 'familyName', label: 'Familienname', required: true },
  { key: 'email', label: 'E-Mail', required: true },
  { key: 'phone', label: 'Telefon', required: true },
  { key: 'street', label: 'Straße und Hausnummer', required: true },
  { key: 'postalCode', label: 'Postleitzahl', required: true },
  { key: 'city', label: 'Ort', required: true },
  { key: 'addressNotes', label: 'Hinweise zur Adresse', multiline: true },
  { key: 'childrenCount', label: 'Anzahl der Kinder', required: true },
  { key: 'withKrampus', label: 'Darf der Krampus mit reinkommen?', required: true },
  { key: 'hidingPlace', label: 'Versteck', required: true, multiline: true },
  { key: 'notes', label: 'Anmerkungen der Familie', multiline: true },
];

function berlinNow(now: Date): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now).replace(' ', 'T');
}

export function availableSlots(
  slots: BookingSlot[], lockedDays: string[], now: Date, current?: string,
): { value: string; label: string }[] {
  const localTime = berlinNow(now);
  return slots.filter((slot) => slot.key > localTime && slot.key !== current &&
    slot.taken < slot.capacity && !lockedDays.includes(slot.date))
    .map((slot) => ({ value: slot.key, label: `${day(slot.date)}, ${slot.time} – ${slot.endTime} Uhr` }));
}

function mailResult(message: string, result: { mailSent: boolean; noticeSent?: boolean | null }): string {
  if (!result.mailSent) return `${message} Die E-Mail ist fehlgeschlagen. Informiere die Familie bitte selbst.`;
  if (result.noticeSent === false) return `${message} Die Benachrichtigung an die alte E-Mail-Adresse ist fehlgeschlagen.`;
  return message;
}

export function bookingEditor(choices: Field['choices'], booking?: StaffBooking): Action {
  return {
    label: booking ? 'Angaben ändern' : 'Termin eintragen',
    confirm: booking ? 'Angaben speichern und die Familie per E-Mail informieren?' : 'Termin eintragen und die Familie per E-Mail informieren?',
    fields: [
      ...(!booking ? [{ key: 'slotKey', label: 'Termin', choices, required: true }] : []),
      ...detailFields.map((field) => ({
        ...field, initial: booking ? String(booking[field.key]) : undefined,
        choices: field.key === 'withKrampus' ? [{ value: 'true', label: 'Ja' }, { value: 'false', label: 'Nein' }] : undefined,
      })),
      messageField,
    ],
    run: async (values) => {
      if (!booking && !choices?.some(({ value }) => value === values.slotKey)) throw new Error('Wähle einen freien Termin.');
      if (values.withKrampus !== 'true' && values.withKrampus !== 'false') throw new Error('Wähle, ob der Krampus mit reinkommen darf.');
      const details = {
        ...Object.fromEntries(detailFields.map(({ key }) => [key, values[key]?.trim() ?? ''])),
        withKrampus: values.withKrampus === 'true',
      };
      const result = await request<{ mailSent: boolean; noticeSent?: boolean | null }>(
        booking ? `${root}/${encodeURIComponent(booking.id)}/details` : `${root}/new`,
        { method: 'POST', body: {
          ...(booking ? { etag: booking.etag } : { slotKey: values.slotKey }),
          details, message: plainTextHtml(values.message),
        } },
      );
      return mailResult(booking ? 'Angaben gespeichert.' : 'Termin eingetragen.', result);
    },
  };
}

export function bookingActions(
  booking: StaffBooking, slots: BookingSlot[], lockedDays: string[], now = new Date(),
): Action[] {
  const path = `${root}/${encodeURIComponent(booking.id)}`;
  const version = { etag: booking.etag, fromSlot: booking.slotKey };
  const active = booking.status === 'pending' || booking.status === 'confirmed';
  const choices = availableSlots(slots, lockedDays, now, booking.slotKey);
  const oldDay = booking.slotKey.slice(0, 10);
  const actions: Action[] = [
    {
      label: 'Nachricht senden',
      fields: [
        { key: 'subject', label: 'Betreff', required: true },
        { ...messageField, required: true },
      ],
      confirm: `Nachricht an Familie ${booking.familyName} senden?`,
      run: async ({ subject, message }) => {
        await request(`${path}/message`, { method: 'POST', body: { subject, message: plainTextHtml(message) } });
        return 'Nachricht gesendet.';
      },
    },
    {
      label: 'Merkmale bearbeiten',
      fields: [{ key: 'tags', label: 'Merkmale, je Zeile eines', initial: booking.internalTags.join('\n'), multiline: true }],
      run: async ({ tags }) => {
        await request(`/api/intern/pflege/nikolaus-bookings/${encodeURIComponent(booking.id)}/tags`, {
          method: 'PUT', body: { tags: (tags ?? '').split('\n').map((tag) => tag.trim()).filter(Boolean), etag: booking.etag },
        });
        return 'Merkmale gespeichert.';
      },
    },
  ];
  if (!active) return actions;
  return [
    ...(oldDay >= berlinNow(now).slice(0, 10) ? [bookingEditor(undefined, booking)] : []),
    ...(choices.length && !lockedDays.includes(oldDay) ? [{
      label: 'Termin verlegen',
      confirm: `Termin von Familie ${booking.familyName} verlegen und die Familie informieren?`,
      fields: [{ key: 'slot', label: 'Neuer Termin', choices, required: true }, messageField],
      run: async ({ slot, message }: Record<string, string>) => {
        if (!choices.some(({ value }) => value === slot)) throw new Error('Wähle einen freien Termin.');
        const result = await request<{ mailSent: boolean }>(`${path}/reschedule`, {
          method: 'POST', body: { ...version, toSlot: slot, message: plainTextHtml(message) },
        });
        return mailResult('Termin verlegt.', result);
      },
    }] : []),
    ...actions,
    {
      label: 'Termin absagen',
      fields: [messageField],
      confirm: `Termin von Familie ${booking.familyName} absagen und die Familie informieren?`,
      run: async ({ message }) => {
        const result = await request<{ mailSent: boolean }>(`${path}/cancel`, {
          method: 'POST', body: { ...version, message: plainTextHtml(message) },
        });
        return mailResult('Termin abgesagt.', result);
      },
    },
  ];
}
