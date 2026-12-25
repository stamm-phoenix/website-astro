import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import { NikolausDetailsEndpoint } from '../endpoints/intern-nikolaus-details';
import { UpdateNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-update';
import lookupHandler from '../endpoints/nikolaus-manage-lookup';
import * as geocoding from '../lib/geocoding';
import * as graphMail from '../lib/mail';
import * as mailQuota from '../lib/nikolaus-mail-quota';
import type { NikolausMailPermit } from '../lib/nikolaus-mail-quota';
import {
  canResendLink,
  findBookingByToken,
  getBooking,
  setBookingRejectedStufen,
} from '../lib/nikolaus-bookings';
import { setBookingTags } from '../lib/nikolaus-booking-changes';
import { getDispoRows } from '../lib/nikolaus-dispo-list';
import { getNikolausSlots } from '../lib/nikolaus-config';
import { dbTest } from './fixtures/database';
import { setupSharedState } from './fixtures/shared-state';
import { FAMILY, insertBooking, insertDispo } from './fixtures/nikolaus-data';
import { TEST_SETTINGS, updateNikolausSettings } from './fixtures/nikolaus-settings';

const NOW = new Date('2026-12-01T12:00:00Z');
const SLOT = getNikolausSlots(TEST_SETTINGS)[0];
const OTHER = getNikolausSlots(TEST_SETTINGS)[1];
const MOVED = { street: 'Bergweg 12', postalCode: '83052', city: 'Bruckmühl' };

/** The real database at a fixed time; the map and the mails are faked and recorded. */
function setup(t: TestContext): { to: string[] } {
  setupSharedState(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(geocoding, 'geocodeAddress', async () => ({
    found: true,
    precision: 'address',
    lat: 47.8601234,
    lon: 11.9504321,
  }));
  t.mock.method(mailQuota, 'reserveNikolausMailQuota', async () => ({}) as NikolausMailPermit);
  t.mock.method(mailQuota, 'consumeNikolausMailPermit', () => true);
  const sent = { to: [] as string[] };
  t.mock.method(graphMail, 'sendMail', async (to: string) => {
    sent.to.push(to);
  });
  return sent;
}

function context(t: TestContext): InvocationContext {
  const result = new InvocationContext();
  t.mock.method(result, 'log', () => undefined);
  t.mock.method(result, 'warn', () => undefined);
  t.mock.method(result, 'error', () => undefined);
  return result;
}

function staff(id: string, body: unknown): HttpRequest {
  return new HttpRequest({
    method: 'POST',
    url: `http://localhost/api/intern/nikolaus/bookings/${id}/details`,
    params: { id },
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

function family(path: string, body: unknown): HttpRequest {
  return new HttpRequest({
    method: 'POST',
    url: `http://localhost/api/nikolaus/manage/${path}`,
    body: { string: JSON.stringify(body) },
  });
}

function detailsOf(booking: typeof FAMILY): typeof FAMILY {
  const {
    familyName,
    email,
    phone,
    street,
    postalCode,
    city,
    addressNotes,
    childrenCount,
    withKrampus,
    hidingPlace,
    notes,
  } = booking;
  return {
    familyName,
    email,
    phone,
    street,
    postalCode,
    city,
    addressNotes,
    childrenCount,
    withKrampus,
    hidingPlace,
    notes,
  };
}

dbTest(
  'a staff change keeps slot, status, link, tags and Dispo and locates the new address',
  async (t) => {
    const sent = setup(t);
    const { booking, token } = await insertBooking(SLOT.key, { email: 'family@example.test' });
    await setBookingTags(booking.id, ['Wölflinge'], booking.etag);
    const tagged = (await getBooking(booking.id))!;
    await setBookingRejectedStufen(booking.id, ['Rover'], tagged.etag);
    await insertDispo(booking.id, SLOT.date, { team: 'B', order: 3, slotKey: SLOT.key });
    const before = (await getBooking(booking.id))!;

    const response = await NikolausDetailsEndpoint(
      staff(booking.id, {
        etag: before.etag,
        details: { ...detailsOf(before), ...MOVED, addressNotes: 'Hinterhaus' },
        message: '',
      }),
      context(t)
    );
    assert.equal(response.status, 200);
    assert.deepEqual(sent.to, ['family@example.test']);

    const after = (await getBooking(booking.id))!;
    assert.equal(after.id, before.id);
    assert.equal(after.slotKey, SLOT.key);
    assert.equal(after.status, 'Bestaetigt');
    assert.equal(after.tokenHash, before.tokenHash);
    assert.equal(after.confirmedAt?.getTime(), before.confirmedAt?.getTime());
    assert.equal(after.changedAt?.getTime(), NOW.getTime());
    assert.deepEqual(after.internalTags, ['Wölflinge']);
    assert.deepEqual(after.rejectedStufen, ['Rover']);
    assert.equal(after.street, 'Bergweg 12');
    assert.equal(after.addressNotes, 'Hinterhaus');
    assert.equal(after.phone, before.phone);
    assert.equal(after.hidingPlace, before.hidingPlace);
    assert.deepEqual(after.geo, {
      Breitengrad: '47.860123',
      Laengengrad: '11.950432',
      GeoGenauigkeit: 'Adresse',
    });
    assert.notEqual(after.etag, before.etag);
    // The planned visit stays; the Dispo reads the new address from the booking
    const [visit] = await getDispoRows(SLOT.date);
    assert.equal(visit.bookingId, booking.id);
    assert.equal(visit.team, 'B');
    // The family's link still works and shows the new details
    assert.equal((await findBookingByToken(token))?.id, booking.id);
    const lookup = await lookupHandler(family('lookup', { token }), context(t));
    assert.equal(lookup.status, 200);
    assert.equal((lookup.jsonBody as { street: string }).street, 'Bergweg 12');
  }
);

dbTest('the family and the team never overwrite each other’s changes', async (t) => {
  setup(t);
  await updateNikolausSettings({ publicActive: true });
  const { booking, token } = await insertBooking(SLOT.key, { email: 'family@example.test' });

  // The team saves first: the family's page from before gets a conflict
  const saved = await NikolausDetailsEndpoint(
    staff(booking.id, { etag: booking.etag, details: { ...detailsOf(booking), ...MOVED } }),
    context(t)
  );
  assert.equal(saved.status, 200);
  const stalePage = await UpdateNikolausBookingEndpoint(
    family('update', { token, etag: booking.etag, ...detailsOf(booking), phone: '0171 9999999' }),
    context(t)
  );
  assert.equal(stalePage.status, 409);
  assert.equal((await getBooking(booking.id))!.street, 'Bergweg 12');

  // The family saves first: the team's dialog from before gets a conflict
  const current = (await getBooking(booking.id))!;
  const own = await UpdateNikolausBookingEndpoint(
    family('update', { token, etag: current.etag, ...detailsOf(current), phone: '0171 9999999' }),
    context(t)
  );
  assert.equal(own.status, 200);
  const staleDialog = await NikolausDetailsEndpoint(
    staff(booking.id, {
      etag: current.etag,
      details: { ...detailsOf(current), childrenCount: 4 },
    }),
    context(t)
  );
  assert.equal(staleDialog.status, 409);
  const final = (await getBooking(booking.id))!;
  assert.equal(final.phone, '0171 9999999');
  assert.equal(final.street, 'Bergweg 12');
  assert.equal(final.childrenCount, FAMILY.childrenCount);
});

dbTest('the team cannot give a booking the address of another active booking', async (t) => {
  const sent = setup(t);
  const { booking, token } = await insertBooking(SLOT.key, { email: 'own@example.test' });
  await insertBooking(OTHER.key, { email: 'taken@example.test' });
  const response = await NikolausDetailsEndpoint(
    staff(booking.id, {
      etag: booking.etag,
      details: { ...detailsOf(booking), email: 'Taken@Example.test' },
    }),
    context(t)
  );
  assert.equal(response.status, 400);
  assert.deepEqual((response.jsonBody as { fields: unknown }).fields, {
    email: 'Für diese E-Mail-Adresse gibt es schon einen anderen Termin.',
  });
  assert.equal((await getBooking(booking.id))!.email, 'own@example.test');
  assert.deepEqual(sent.to, []);

  const moved = await NikolausDetailsEndpoint(
    staff(booking.id, {
      etag: booking.etag,
      details: { ...detailsOf(booking), email: 'neu@example.test' },
    }),
    context(t)
  );
  assert.equal(moved.status, 200);
  assert.deepEqual(sent.to, ['neu@example.test', 'own@example.test']);
  // The link of the previous address stops working; the new one is only in the mail
  assert.equal(await findBookingByToken(token), undefined);
  const after = (await getBooking(booking.id))!;
  assert.notEqual(after.tokenHash, booking.tokenHash);
  assert.equal(after.email, 'neu@example.test');
});

dbTest('a failed mail with the new link keeps the change and the old link invalid', async (t) => {
  setup(t);
  t.mock.method(graphMail, 'sendMail', async (to: string) => {
    if (to === 'neu@example.test') throw new Error('Graph down');
  });
  const { booking, token } = await insertBooking(SLOT.key, {
    email: 'alt@example.test',
    // Booked a minute ago: the resend cooldown of the old link is still running
    link_sent_at: new Date(NOW.getTime() - 60_000),
  });
  const response = await NikolausDetailsEndpoint(
    staff(booking.id, {
      etag: booking.etag,
      details: { ...detailsOf(booking), email: 'neu@example.test' },
    }),
    context(t)
  );
  assert.equal(response.status, 200);
  const body = response.jsonBody as {
    mailSent: boolean;
    linkMissing: boolean;
    booking: { etag: string };
  };
  assert.equal(body.mailSent, false);
  assert.equal(body.linkMissing, true);
  const after = (await getBooking(booking.id))!;
  assert.equal(after.email, 'neu@example.test');
  assert.equal(await findBookingByToken(token), undefined);
  // No cooldown: the family can request a link with its new address right away
  assert.equal(after.linkSentAt, undefined);
  assert.equal(canResendLink(after, NOW), true);
  assert.equal(body.booking.etag, after.etag);
});
