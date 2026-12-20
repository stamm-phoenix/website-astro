import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext, type HttpResponseInit } from '@azure/functions';
import { NikolausDetailsEndpoint } from '../endpoints/intern-nikolaus-details';
import * as db from '../lib/db';
import * as graphMail from '../lib/mail';
import * as mailQuota from '../lib/nikolaus-mail-quota';
import type { NikolausMailPermit } from '../lib/nikolaus-mail-quota';
import * as bookings from '../lib/nikolaus-bookings';
import * as bookingDetails from '../lib/nikolaus-booking-details';
import type { NikolausBooking } from '../lib/nikolaus-booking-rows';
import { getNikolausSlots } from '../lib/nikolaus-config';
import {
  STAFF_DETAILS_ERRORS,
  describeDetailChanges,
  emailChanged,
  toStaffDetailsErrors,
} from '../lib/nikolaus-details-model';
import { sendEmailChangedNotice } from '../lib/nikolaus-mails';
import { sendStaffDetailsChangedMail } from '../lib/nikolaus-staff-details-mail';
import { validateNikolausDetails } from '../lib/nikolaus-validation';
import { hashToken } from '../lib/nikolaus-token';
import { setupSharedState } from './fixtures/shared-state';
import { TEST_SETTINGS, mockNikolausSettings } from './fixtures/nikolaus-settings';
import { FAMILY } from './fixtures/nikolaus-data';

const NOW = new Date('2026-12-01T12:00:00Z');
const SLOT = getNikolausSlots(TEST_SETTINGS)[0];

const PRINCIPAL = {
  identityProvider: 'aad',
  userId: 'staff-test',
  userDetails: 'anna.leiterin@example.test',
  userRoles: ['authenticated', 'team_leitende'],
};

function stored(patch: Partial<NikolausBooking> = {}): NikolausBooking {
  return {
    ...FAMILY,
    id: '7',
    etag: 'AAAAAAAAB9E=',
    slotKey: SLOT.key,
    status: 'Bestaetigt',
    geo: { Breitengrad: '47.850000', Laengengrad: '11.700000', GeoGenauigkeit: 'Adresse' },
    internalTags: ['Wölflinge'],
    rejectedStufen: [],
    tokenHash: 'hash',
    reservedUntil: undefined,
    confirmedAt: new Date('2026-11-20T10:00:00Z'),
    changedAt: undefined,
    linkSentAt: undefined,
    ...patch,
  };
}

function post(id: string, body: unknown): HttpRequest {
  return new HttpRequest({
    method: 'POST',
    url: `http://localhost/api/intern/nikolaus/bookings/${id}/details`,
    params: { id },
    headers: {
      'x-ms-client-principal': Buffer.from(JSON.stringify(PRINCIPAL)).toString('base64'),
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

interface SentMail {
  to: string;
  subject: string;
  html: string;
}

/** The endpoint with a stored booking, mails captured and no database. */
function setup(t: TestContext, booking: NikolausBooking = stored()) {
  setupSharedState(t);
  mockNikolausSettings(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(db, 'getDb', () => {
    throw new Error('Must not access the database');
  });
  const sent: SentMail[] = [];
  t.mock.method(mailQuota, 'reserveNikolausMailQuota', async () => ({}) as NikolausMailPermit);
  t.mock.method(mailQuota, 'consumeNikolausMailPermit', () => true);
  const mail = t.mock.method(
    graphMail,
    'sendMail',
    async (to: string, subject: string, html: string) => {
      sent.push({ to, subject, html });
    }
  );
  t.mock.method(bookings, 'getBooking', async (id: string) =>
    id === booking.id ? booking : undefined
  );
  const update = t.mock.method(
    bookingDetails,
    'updateBookingDetails',
    async (current: NikolausBooking, details: typeof FAMILY, _now?: Date, tokenHash?: string) => ({
      ...current,
      ...details,
      tokenHash: tokenHash ?? current.tokenHash,
      etag: 'AAAAAAAAB9I=',
      changedAt: NOW,
    })
  );
  return { sent, mail, update, booking };
}

async function call(t: TestContext, id: string, body: unknown): Promise<HttpResponseInit> {
  return NikolausDetailsEndpoint(post(id, body), context(t));
}

function json(response: HttpResponseInit): Record<string, unknown> {
  return response.jsonBody as Record<string, unknown>;
}

const MOVED = { ...FAMILY, street: 'Bergweg 12', postalCode: '83052', city: 'Bruckmühl' };

test('the changes list the entries of the booking form with their old and new value', () => {
  assert.deepEqual(describeDetailChanges(FAMILY, FAMILY), []);
  assert.deepEqual(
    describeDetailChanges(FAMILY, { ...MOVED, withKrampus: true, notes: 'Hund im Garten' }),
    [
      {
        label: 'Adresse',
        before: 'Teststraße 1, 83620 Testort',
        after: 'Bergweg 12, 83052 Bruckmühl',
      },
      { label: 'Krampus', before: 'bleibt draußen', after: 'darf mit reinkommen' },
      { label: 'Bemerkungen', before: '', after: 'Hund im Garten' },
    ]
  );
  assert.equal(emailChanged(FAMILY, { ...FAMILY, email: 'FAMILY@example.test' }), false);
  assert.equal(emailChanged(FAMILY, { ...FAMILY, email: 'neu@example.test' }), true);
});

test('invalid fields get the messages for leaders, never the wording for families', () => {
  const { errors } = validateNikolausDetails({});
  const staff = toStaffDetailsErrors(errors);
  assert.deepEqual(Object.keys(staff).sort(), Object.keys(errors).sort());
  for (const [field, message] of Object.entries(staff)) {
    assert.equal(message, STAFF_DETAILS_ERRORS[field as keyof typeof STAFF_DETAILS_ERRORS]);
    assert.doesNotMatch(message ?? '', /\b(Sie|Ihr|Ihre|Ihren)\b/);
  }
});

test('a change of the address is saved, located again and mailed to the family', async (t) => {
  const { sent, update, booking } = setup(t);
  const response = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...MOVED, street: '  Bergweg 12 ' },
    message: '<p>Wie am Telefon besprochen.</p>',
  });
  assert.equal(response.status, 200);
  const body = json(response);
  assert.equal(body.mailSent, true);
  assert.equal(body.noticeSent, null);
  assert.equal((body.booking as { street: string }).street, 'Bergweg 12');
  assert.deepEqual((body.booking as { internalTags: string[] }).internalTags, ['Wölflinge']);

  // The whole validated details go to the update, with the version the leader saw
  assert.equal(update.mock.callCount(), 1);
  const [current, details, , tokenHash] = update.mock.calls[0].arguments;
  assert.equal(current.etag, booking.etag);
  assert.deepEqual(details, MOVED);
  // The family's link stays the same
  assert.equal(tokenHash, undefined);

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, FAMILY.email);
  assert.equal(sent[0].subject, 'Nikolausdienst: Ihre Angaben wurden geändert');
  assert.match(sent[0].html, /Bergweg 12, 83052 Bruckmühl/);
  assert.match(sent[0].html, /bisher: Teststraße 1, 83620 Testort/);
  assert.match(sent[0].html, /Wie am Telefon besprochen/);
  assert.match(sent[0].html, /Anna – für das Team vom Nikolausdienst/);
  assert.match(sent[0].html, /aus unseren bisherigen E-Mails gilt weiter/);
  // The internal tags are never shown to the family
  assert.doesNotMatch(sent[0].html, /Wölflinge/);
});

test('a new e-mail address gets the mail with a new link, the previous one a notice', async (t) => {
  const { sent, update, booking } = setup(t);
  const response = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, email: 'neu@example.test' },
  });
  assert.equal(response.status, 200);
  assert.equal(json(response).noticeSent, true);
  assert.deepEqual(
    sent.map((mail) => mail.to),
    ['neu@example.test', FAMILY.email]
  );
  // The old mailbox may be a stranger's: the booking gets a new link, sent only to the new address
  const tokenHash = update.mock.calls[0].arguments[3];
  assert.ok(tokenHash);
  const link = /href="http:\/\/localhost\/nikolaus\/termin#token=([\w-]+)"/.exec(sent[0].html);
  assert.ok(link, 'the mail carries the new link');
  assert.equal(hashToken(link[1]), tokenHash);
  assert.match(sent[0].html, /Links aus früheren E-Mails funktionieren nicht mehr/);
  assert.doesNotMatch(sent[1].html, /token=/);
  assert.match(sent[1].html, /unser Team hat bei Ihrem Nikolaus-Termin die E-Mail-Adresse/);
  assert.match(sent[1].html, /der Link aus unseren bisherigen E-Mails funktioniert nicht mehr/);
  // … and never learns the new address
  assert.doesNotMatch(sent[1].html, /neu@example\.test/);
  assert.match(sent[1].html, /Falls das nicht mit Ihnen abgesprochen war/);
});

test('a failed mail keeps the saved change and tells the leader', async (t) => {
  const { mail, booking } = setup(t);
  mail.mock.mockImplementation(async () => {
    throw new Error('Graph down');
  });
  const response = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, email: 'neu@example.test' },
  });
  assert.equal(response.status, 200);
  assert.equal(json(response).mailSent, false);
  assert.equal(json(response).noticeSent, false);
});

test('when the mail with the new link fails, the old link stays invalid', async (t) => {
  const { mail, sent, booking } = setup(t);
  mail.mock.mockImplementation(async (to: string, subject: string, html: string) => {
    if (to === 'neu@example.test') throw new Error('Graph down');
    sent.push({ to, subject, html });
  });
  const restore = t.mock.method(bookings, 'restorePreviousToken', async () => undefined);
  const response = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, email: 'neu@example.test' },
  });
  assert.equal(response.status, 200);
  assert.equal(json(response).mailSent, false);
  assert.equal(json(response).linkMissing, true);
  // The test settings have the online booking closed: no link request on the Nikolaus page
  assert.equal(json(response).linkRequestOpen, false);
  // The old mailbox may be a stranger's: it never gets its link back
  assert.equal(restore.mock.callCount(), 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, FAMILY.email);
  assert.match(sent[0].html, /funktioniert nicht mehr/);
});

test('an unconfirmed booking with a new address is asked to confirm via the new link', async (t) => {
  const reservedUntil = new Date(NOW.getTime() + 60 * 60_000);
  const { sent, booking } = setup(t, stored({ status: 'Ausstehend', reservedUntil }));
  const response = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, email: 'neu@example.test' },
  });
  assert.equal(response.status, 200);
  assert.match(sent[0].html, /Ihr Termin ist noch nicht bestätigt/);
  assert.match(sent[0].html, /Termin bestätigen/);
  assert.match(sent[0].html, /14:00 Uhr/);
});

test('without a new link an unconfirmed booking keeps its confirmation request', async (t) => {
  const reservedUntil = new Date(NOW.getTime() + 60 * 60_000);
  const { sent, booking } = setup(t, stored({ status: 'Ausstehend', reservedUntil }));
  const response = await call(t, booking.id, { etag: booking.etag, details: MOVED });
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0].html, /noch nicht bestätigt|token=/);
});

test('invalid input, a stale view, an inactive booking or no change save nothing', async (t) => {
  const { update, sent, booking } = setup(t);
  const cases: [unknown, number, string | undefined][] = [
    [{ etag: booking.etag, details: { ...FAMILY, postalCode: '123' } }, 400, 'INVALID'],
    [{ etag: booking.etag }, 400, 'INVALID'],
    [{ etag: booking.etag, details: [] }, 400, 'INVALID'],
    [{ etag: 'AAAAAAAAAAE=', details: MOVED }, 409, 'CONFLICT'],
    [{ etag: '*', details: MOVED }, 409, 'CONFLICT'],
    [{ details: MOVED }, 409, 'CONFLICT'],
    [{ etag: booking.etag, details: FAMILY }, 400, 'UNCHANGED'],
    [{ etag: booking.etag, details: MOVED, message: 'x'.repeat(5001) }, 400, 'INVALID'],
  ];
  for (const [body, status, code] of cases) {
    const response = await call(t, booking.id, body);
    assert.equal(response.status, status, JSON.stringify(body).slice(0, 80));
    assert.equal(json(response).code, code);
  }
  const invalid = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, postalCode: '123' },
  });
  assert.deepEqual(json(invalid).fields, { postalCode: STAFF_DETAILS_ERRORS.postalCode });
  assert.equal((await call(t, '999', { etag: booking.etag, details: MOVED })).status, 404);
  assert.equal((await call(t, 'abc', { etag: booking.etag, details: MOVED })).status, 404);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(sent.length, 0);
});

test('cancelled, expired and past bookings cannot be changed', async (t) => {
  for (const patch of [
    { status: 'Storniert' as const },
    { status: 'Abgelaufen' as const },
    { status: 'Ausstehend' as const, reservedUntil: new Date(NOW.getTime() - 1) },
    { slotKey: '2026-11-30T17:00' },
  ]) {
    await t.test(JSON.stringify(patch), async (st) => {
      const { update, booking } = setup(st, stored(patch));
      const response = await call(st, booking.id, { etag: booking.etag, details: MOVED });
      assert.equal(response.status, 400);
      assert.equal(update.mock.callCount(), 0);
    });
  }
  // A pending reservation can be changed like a confirmed booking
  await t.test('pending', async (st) => {
    const booking = stored({
      status: 'Ausstehend',
      reservedUntil: new Date(NOW.getTime() + 60_000),
    });
    setup(st, booking);
    const response = await call(st, booking.id, { etag: booking.etag, details: MOVED });
    assert.equal(response.status, 200);
  });
});

test('an address taken meanwhile and a lost race answer without a mail', async (t) => {
  const { update, sent, booking } = setup(t);
  update.mock.mockImplementation(async () => {
    throw new bookingDetails.BookingEmailExistsError();
  });
  const taken = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...FAMILY, email: 'taken@example.test' },
  });
  assert.equal(taken.status, 400);
  assert.deepEqual(json(taken).fields, {
    email: 'Für diese E-Mail-Adresse gibt es schon einen anderen Termin.',
  });
  update.mock.mockImplementation(async () => {
    throw new db.VersionConflictError();
  });
  const raced = await call(t, booking.id, { etag: booking.etag, details: MOVED });
  assert.equal(raced.status, 409);
  assert.equal(sent.length, 0);
});

test('the mail escapes the family’s input and names a removed slot by its key', async (t) => {
  const { sent } = setup(t);
  const details = { ...FAMILY, familyName: '<b>Müller</b>', notes: 'Zeile 1\n<script>' };
  await sendStaffDetailsChangedMail({
    details,
    slot: '2026-12-06T19:30',
    changes: describeDetailChanges(FAMILY, details),
    senderName: 'Anna',
  });
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0].html, /<script|<b>Müller/i);
  assert.match(sent[0].html, /&lt;b&gt;Müller&lt;\/b&gt;/);
  assert.match(sent[0].html, /Zeile 1<br \/>&lt;script&gt;/);
  assert.match(sent[0].html, /19:30 Uhr/);
});

test('the notice of the family’s own change keeps its wording', async (t) => {
  const { sent } = setup(t);
  await sendEmailChangedNotice('alt@example.test', 'neu@example.test', 'Huber');
  assert.match(sent[0].html, /bei Ihrem Nikolaus-Termin wurde die E-Mail-Adresse auf/);
  assert.match(sent[0].html, /Falls Sie diese Änderung nicht vorgenommen haben/);
});

test('the team can change the details within the families’ change deadline', async (t) => {
  const { sent, update, booking } = setup(t);
  // Three hours before the visit on 5 December, long after the 24-hour deadline for families
  t.mock.timers.setTime(new Date('2026-12-05T14:00:00+01:00').getTime());
  assert.equal(SLOT.key, '2026-12-05T17:00');
  const response = await call(t, booking.id, { etag: booking.etag, details: MOVED });
  assert.equal(response.status, 200);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(sent.length, 1);
  // The family still learns the new address on the visit day itself
  const sameDay = new Date('2026-12-05T20:30:00+01:00').getTime();
  t.mock.timers.setTime(sameDay);
  const late = await call(t, booking.id, {
    etag: booking.etag,
    details: { ...MOVED, addressNotes: 'Hinterhaus' },
  });
  assert.equal(late.status, 200);
});
