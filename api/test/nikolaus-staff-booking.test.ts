import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import * as geocoding from '../lib/geocoding';
import * as graphMail from '../lib/mail';
import * as mailQuota from '../lib/nikolaus-mail-quota';
import type { NikolausMailPermit } from '../lib/nikolaus-mail-quota';
import { getNikolausSlots } from '../lib/nikolaus-config';
import { TEST_SETTINGS } from './fixtures/nikolaus-settings';
import * as mails from '../lib/nikolaus-staff-booking-mail';
import type { StaffBookingMailData } from '../lib/nikolaus-staff-booking-mail';
import { findBookingByToken, getAllBookings } from '../lib/nikolaus-bookings';
import { setDayLock } from '../lib/nikolaus-day-lock';
import { NikolausBookingAddEndpoint } from '../endpoints/intern-nikolaus-booking-add';
import { dbTest } from './fixtures/database';
import { setupSharedState } from './fixtures/shared-state';
import { FAMILY, insertBooking } from './fixtures/nikolaus-data';

// Six hours before the first slot (17:00 in Berlin): long after the change deadline
const NOW = new Date('2026-12-05T10:00:00Z');
const SLOT = '2026-12-05T17:00';

/** Mocks the mail once per test: a second mock of the same method would outlive the test. */
function setup(t: TestContext, mailFails = false): StaffBookingMailData[] {
  setupSharedState(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(geocoding, 'geocodeAddress', async () => ({ found: false }));
  const sent: StaffBookingMailData[] = [];
  t.mock.method(mails, 'sendStaffBookingMail', async (data: StaffBookingMailData) => {
    if (mailFails) throw new Error('Graph is down');
    sent.push(data);
  });
  return sent;
}

function add(body: unknown): HttpRequest {
  return new HttpRequest({
    method: 'POST',
    url: 'http://localhost/api/intern/nikolaus/bookings/new',
    headers: {
      'x-ms-client-principal': Buffer.from(
        JSON.stringify({
          identityProvider: 'aad',
          userId: 'staff-test',
          userDetails: 'staff@example.test',
          userRoles: ['authenticated', 'team_leitende'],
        })
      ).toString('base64'),
    },
    body: { string: JSON.stringify(body) },
  });
}

function context(t: TestContext): InvocationContext {
  const result = new InvocationContext();
  t.mock.method(result, 'log', () => undefined);
  t.mock.method(result, 'warn', () => undefined);
  t.mock.method(result, 'error', () => undefined);
  return result;
}

dbTest(
  'staff enter a confirmed booking after the change deadline while the online booking is off',
  async (t) => {
    const sent = setup(t);
    const response = await NikolausBookingAddEndpoint(
      add({ slotKey: SLOT, details: FAMILY }),
      context(t)
    );
    assert.equal(response.status, 200);
    const body = response.jsonBody as {
      booking: { status: string; slotKey: string };
      mailSent: boolean;
    };
    assert.equal(body.booking.status, 'confirmed');
    assert.equal(body.booking.slotKey, SLOT);
    assert.equal(body.mailSent, true);

    // The family's mail carries a working link to the booking
    assert.equal(sent.length, 1);
    const token = new URLSearchParams(new URL(sent[0].manageUrl).hash.slice(1)).get('token');
    const stored = await findBookingByToken(token ?? '');
    assert.equal(stored?.status, 'Bestaetigt');
    assert.equal(stored?.reservedUntil, undefined);
    assert.equal(stored?.confirmedAt?.getTime(), NOW.getTime());
  }
);

dbTest('a failed mail lets the family request its link at once', async (t) => {
  setup(t, true);
  const response = await NikolausBookingAddEndpoint(
    add({ slotKey: SLOT, details: FAMILY }),
    context(t)
  );
  assert.equal(response.status, 200);
  assert.deepEqual(
    { ...(response.jsonBody as object), booking: undefined },
    { booking: undefined, mailSent: false, linkRequestOpen: false }
  );
  const [stored] = await getAllBookings();
  assert.equal(stored.status, 'Bestaetigt');
  assert.equal(stored.linkSentAt, undefined);
});

dbTest('a locked day takes no booking until it is unlocked', async (t) => {
  setup(t);
  await setDayLock('2026-12-05', true, 'Nico');
  const locked = await NikolausBookingAddEndpoint(
    add({ slotKey: SLOT, details: FAMILY }),
    context(t)
  );
  assert.equal(locked.status, 409);
  assert.equal((locked.jsonBody as { code: string }).code, 'DAY_LOCKED');
  assert.equal((await getAllBookings()).length, 0);

  await setDayLock('2026-12-05', false, 'Nico');
  const unlocked = await NikolausBookingAddEndpoint(
    add({ slotKey: SLOT, details: FAMILY }),
    context(t)
  );
  assert.equal(unlocked.status, 200);
});

dbTest('full slots, taken addresses and started slots are refused', async (t) => {
  setup(t);
  // The day has two teams
  await insertBooking(SLOT);
  await insertBooking(SLOT);
  const full = await NikolausBookingAddEndpoint(
    add({ slotKey: SLOT, details: FAMILY }),
    context(t)
  );
  assert.equal(full.status, 409);
  assert.equal((full.jsonBody as { code: string }).code, 'SLOT_FULL');

  const { booking } = await insertBooking('2026-12-06T17:00');
  const taken = await NikolausBookingAddEndpoint(
    add({ slotKey: '2026-12-05T17:30', details: { ...FAMILY, email: booking.email } }),
    context(t)
  );
  assert.equal(taken.status, 400);
  assert.ok((taken.jsonBody as { fields: Record<string, string> }).fields.email);

  t.mock.timers.setTime(new Date('2026-12-05T16:00:00Z').getTime());
  const started = await NikolausBookingAddEndpoint(
    add({ slotKey: SLOT, details: FAMILY }),
    context(t)
  );
  assert.equal(started.status, 400);
  assert.ok((started.jsonBody as { fields: Record<string, string> }).fields.slotKey);
  assert.equal((await getAllBookings()).length, 3);
});

test('the mail tells the family that the team entered the booking and links its page', async (t) => {
  setupSharedState(t);
  t.mock.method(mailQuota, 'reserveNikolausMailQuota', async () => ({}) as NikolausMailPermit);
  t.mock.method(mailQuota, 'consumeNikolausMailPermit', () => true);
  const sent = t.mock.method(graphMail, 'sendMail', async () => undefined);
  const slot = getNikolausSlots(TEST_SETTINGS).find((s) => s.key === SLOT)!;
  const data = {
    details: FAMILY,
    slot,
    config: TEST_SETTINGS,
    manageUrl: 'https://example.test/nikolaus/termin#token=abc',
    messageHtml: '<p>Wie am Telefon besprochen.</p>',
    senderName: 'Nico',
  };

  // After the change deadline: changes only by mail
  await mails.sendStaffBookingMail({ ...data, now: NOW });
  const [to, subject, late] = sent.mock.calls[0].arguments as string[];
  assert.equal(to, FAMILY.email);
  assert.match(subject, /eingetragen/);
  assert.match(late, /für Sie eingetragen/);
  assert.match(late, /nichts mehr bestätigen/);
  assert.match(late, /#token=abc/);
  assert.match(late, /Wie am Telefon besprochen/);
  assert.match(late, /nur noch per E-Mail/);
  assert.doesNotMatch(late, /umbuchen/);

  // Days before: changes on the booking page until the deadline
  const early = new Date('2026-12-01T12:00:00Z');
  await mails.sendStaffBookingMail({
    ...data,
    config: { ...TEST_SETTINGS, publicActive: true },
    now: early,
  });
  const open = sent.mock.calls[1].arguments[2] as string;
  assert.match(open, /umbuchen oder absagen/);
  assert.doesNotMatch(open, /nur noch per E-Mail/);

  // The online booking is off: rebooking on the page is refused, so the mail does not offer it
  await mails.sendStaffBookingMail({ ...data, now: early });
  const closed = sent.mock.calls[2].arguments[2] as string;
  assert.match(closed, /ändern oder absagen/);
  assert.match(closed, /anderen Termin schreiben Sie uns/);
  assert.doesNotMatch(closed, /umbuchen/);
});
