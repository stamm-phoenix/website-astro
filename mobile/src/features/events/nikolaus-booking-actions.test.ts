import { afterEach, expect, test } from 'bun:test';
import type { StaffBooking } from 'api/lib/nikolaus-api';
import { bindSession } from '../../connection/api';
import { plainTextHtml } from './labels';
import { availableSlots, bookingActions } from './nikolaus-booking-actions';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  bindSession(null, null);
});

test('excludes past, full, locked and current appointments in Berlin time', () => {
  const slot = (date: string, time: string, taken = 0) => ({
    date, time, key: `${date}T${time}`, endTime: '21:00', capacity: 1, taken,
  });
  const result = availableSlots([
    slot('2027-12-05', '17:00'),
    slot('2027-12-05', '17:30'),
    slot('2027-12-05', '18:00', 1),
    slot('2027-12-05', '18:30'),
    slot('2027-12-06', '18:30'),
  ], ['2027-12-06'], new Date('2027-12-05T16:05:00Z'), '2027-12-05T17:30');
  expect(result.map(({ value }) => value)).toEqual(['2027-12-05T18:30']);
});

const booking: StaffBooking = {
  id: '42', etag: '"5"', slotKey: '2027-12-05T17:00', status: 'confirmed',
  familyName: 'Muster', email: 'muster@example.invalid', phone: '0800012345',
  street: 'Musterstraße 1', postalCode: '99999', city: 'Musterort', addressNotes: '',
  childrenCount: 2, withKrampus: false, hidingPlace: 'Vor der Tür', notes: '',
  location: null, reservedUntil: null, confirmedAt: null, changedAt: null, internalTags: [],
};

test('cancellation sends the displayed version and reports saved changes after mail failure', async () => {
  bindSession('test', null);
  globalThis.fetch = async (input, options) => {
    expect(String(input)).toEndWith('/api/intern/nikolaus/bookings/42/cancel');
    expect(JSON.parse(String(options?.body))).toEqual({
      fromSlot: booking.slotKey, etag: booking.etag, message: 'A &amp; B<br>&lt;Danke&gt;',
    });
    return Response.json({ mailSent: false });
  };
  const cancel = bookingActions(booking, [], [], new Date('2027-11-01')).find(({ label }) => label === 'Termin absagen');
  expect(cancel?.confirm).toContain('Muster');
  await expect(cancel?.run({ message: 'A & B\n<Danke>' })).resolves.toContain('Termin abgesagt. Die E-Mail ist fehlgeschlagen.');
});

test('finished bookings cannot be edited, moved or cancelled', () => {
  const actions = bookingActions({ ...booking, status: 'expired' }, [], [], new Date('2027-11-01'));
  expect(actions.map(({ label }) => label)).toEqual(['Nachricht senden', 'Merkmale bearbeiten']);
  expect(plainTextHtml('  <b>Familie & Team</b>  ')).toBe('&lt;b&gt;Familie &amp; Team&lt;/b&gt;');
});
