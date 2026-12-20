import assert from 'node:assert/strict';
import test from 'node:test';
import type { NikolausBooking } from '../lib/nikolaus-booking-rows';
import { toPublicBookingInfo } from '../lib/nikolaus-api';
import { HttpRequest } from '@azure/functions';
import { ConfirmNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-confirm';
import ResendNikolausLinkEndpoint from '../endpoints/nikolaus-manage-resend-link';
import * as mailQuota from '../lib/nikolaus-mail-quota';
import type { NikolausMailPermit } from '../lib/nikolaus-mail-quota';
import { solvedAltcha, useAltcha } from './fixtures/altcha';
import { setupSharedState } from './fixtures/shared-state';
import * as mails from '../lib/nikolaus-mails';
import { NikolausSteuerungSave } from '../endpoints/intern-nikolaus-steuerung';
import { getDb } from '../lib/db';
import type { NikolausSettings } from '../lib/nikolaus-config';
import { getNikolausSlots } from '../lib/nikolaus-config';
import { findActiveBookingByEmail, getBooking } from '../lib/nikolaus-bookings';
import { loadNikolausSettings, saveNikolausSettings } from '../lib/nikolaus-settings';
import { NikolausStateConflictError } from '../lib/nikolaus-state';
import {
  getDispoRows,
  getDispoVersion,
  saveDispo,
  setDispoVisited,
} from '../lib/nikolaus-dispo-list';
import { dbTest } from './fixtures/database';
import { insertBooking, insertDispo, insertHelper } from './fixtures/nikolaus-data';
import { TEST_SETTINGS } from './fixtures/nikolaus-settings';
import {
  NOW,
  body,
  captureRebuilds,
  context,
  request,
  settings,
} from './fixtures/nikolaus-steuerung';

// Reducing days or teams under bookings and plans: accepting, re-asking and blocking

dbTest(
  'teams can be reduced under bookings and plans when the conflicts are accepted',
  async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: NOW });
    const [first] = getNikolausSlots(TEST_SETTINGS);
    const a = await insertBooking(first.key);
    await insertBooking(first.key);
    await insertDispo(a.booking.id, '2026-12-06', { team: 'C' });
    const helper = await insertHelper({
      name: 'Anna',
      availability: { '2026-12-06': ['Nikolaus'] },
    });
    await getDb()
      .insertInto('nikolaus.assignment')
      .values({
        helper_id: Number(helper),
        date: '2026-12-06',
        team: 'C',
        role: 'Nikolaus',
        fixed: false,
      })
      .execute();
    const { etag } = await loadNikolausSettings();
    const fewerTeams = settings({
      days: [
        { ...TEST_SETTINGS.days[0], teams: 1 },
        { ...TEST_SETTINGS.days[1], teams: 2 },
      ],
    });

    let shown: string[] = [];
    await assert.rejects(saveNikolausSettings(fewerTeams, etag, 'staff', NOW), (error: unknown) => {
      assert.equal((error as { acceptable: boolean }).acceptable, true);
      shown = (error as { conflicts: string[] }).conflicts;
      return true;
    });
    // Only the conflicts shown count; one less is not enough
    await assert.rejects(
      saveNikolausSettings(fewerTeams, etag, 'staff', NOW, { acceptConflicts: shown.slice(1) }),
      /passen nicht/
    );

    const rebuilds = captureRebuilds(t);
    const response = await NikolausSteuerungSave(
      request('PUT', { etag, settings: fewerTeams, acceptConflicts: shown }),
      context(t)
    );
    assert.equal(response.status, 200);
    assert.deepEqual(body(response).acceptedConflicts, shown);
    assert.deepEqual(body(response).clearUp, { bookings: true, plans: true });
    assert.deepEqual(rebuilds, ['nikolaus']);
    assert.deepEqual((await loadNikolausSettings()).settings.days, fewerTeams.days);
    // Bookings and the Einteilung stay; the team moves them afterwards. The route of the removed
    // team C goes, so nobody drives it; the Dispo plans its families anew.
    assert.equal((await getDb().selectFrom('nikolaus.booking').selectAll().execute()).length, 2);
    assert.equal(
      (await getDb().selectFrom('nikolaus.dispo_visit').selectAll().execute()).length,
      0
    );
    assert.equal((await getDb().selectFrom('nikolaus.assignment').selectAll().execute()).length, 1);
    const [entry] = (body(response).log as { details: Record<string, unknown> }[]) ?? [];
    assert.deepEqual(entry.details.acceptedConflicts, shown);

    // Conflicts accepted before are not asked for again by an unrelated save
    const { etag: next } = await loadNikolausSettings();
    await saveNikolausSettings({ ...fewerTeams, maintenance: true }, next, 'staff', NOW);
    const [log] = (
      await getDb()
        .selectFrom('nikolaus.audit_log')
        .select('details')
        .orderBy('id', 'desc')
        .execute()
    ).map((row) => JSON.parse(row.details) as Record<string, unknown>);
    assert.equal(log.acceptedConflicts, undefined);

    // A route of the removed team that is still loaded can no longer check off before its day
    await insertDispo(a.booking.id, '2026-12-06', { team: 'C' });
    const [row] = await getDispoRows('2026-12-06');
    await assert.rejects(setDispoVisited(row, true, NOW.toISOString()), NikolausStateConflictError);

    // Once the day is over, a late check-off of the offline queue is still taken
    const after = new Date('2026-12-07T09:00:00Z');
    t.mock.timers.setTime(after.getTime());
    const done = await setDispoVisited(row, true, after.toISOString());
    assert.equal(done.visited, true);
  }
);

dbTest('an accepted overbooking only needs accepting again when it gets worse', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const [first] = getNikolausSlots(TEST_SETTINGS);
  for (let i = 0; i < 3; i++) await insertBooking(first.key);
  const withTeams = (teams: number): NikolausSettings =>
    settings({ days: [{ ...TEST_SETTINGS.days[0], teams }, TEST_SETTINGS.days[1]] });

  // Already 3 bookings for 2 teams; one team less makes it worse
  let shown: string[] = [];
  const { etag } = await loadNikolausSettings();
  await assert.rejects(saveNikolausSettings(withTeams(1), etag, 'staff', NOW), (error: unknown) => {
    shown = (error as { conflicts: string[] }).conflicts;
    return true;
  });
  await saveNikolausSettings(withTeams(1), etag, 'staff', NOW, { acceptConflicts: shown });

  // Back to 2 teams is better, though still overbooked
  const { etag: next } = await loadNikolausSettings();
  await saveNikolausSettings(withTeams(2), next, 'staff', NOW);
  assert.equal((await loadNikolausSettings()).settings.days[0].teams, 2);
});

dbTest('on its visit day a team of the Dispo is planned out of the Dispo first', async (t) => {
  // 5 December, 10:00 in Berlin: hours before the start, but the teams may already prepare
  const morning = new Date('2026-12-05T09:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: morning });
  const { booking } = await insertBooking('2026-12-05T18:00');
  await insertDispo(booking.id, '2026-12-05', { team: 'B', slotKey: '2026-12-05T18:00' });
  const { etag } = await loadNikolausSettings();
  const fewerTeams = settings({
    days: [{ ...TEST_SETTINGS.days[0], teams: 1 }, TEST_SETTINGS.days[1]],
  });
  await assert.rejects(
    saveNikolausSettings(fewerTeams, etag, 'staff', morning, { acceptConflicts: ['x'] }),
    (error: unknown) =>
      (error as { acceptable: boolean }).acceptable === false &&
      (error as { conflicts: string[] }).conflicts.some((c) =>
        /Team B hat heute eine Route in der Dispo/.test(c)
      )
  );

  // Once the Dispo gives the visit to team A, team B can go
  const [row] = await getDispoRows('2026-12-05');
  await saveDispo(
    '2026-12-05',
    [
      {
        bookingId: row.bookingId,
        team: 'A',
        order: 1,
        slotKey: row.slotKey,
        plannedArrival: row.plannedArrival,
        fixed: false,
      },
    ],
    getDispoVersion(await getDispoRows('2026-12-05'))
  );
  await saveNikolausSettings(fewerTeams, etag, 'staff', morning);
  assert.equal((await loadNikolausSettings()).settings.days[0].teams, 1);
});

dbTest('a team that has checked off visits cannot be removed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const { booking } = await insertBooking('2026-12-06T17:00');
  await insertDispo(booking.id, '2026-12-06', { team: 'C', visitedAt: NOW });
  const { etag } = await loadNikolausSettings();
  const fewerTeams = settings({
    days: [TEST_SETTINGS.days[0], { ...TEST_SETTINGS.days[1], teams: 2 }],
  });
  const response = await NikolausSteuerungSave(
    request('PUT', { etag, settings: fewerTeams, acceptConflicts: ['anything'] }),
    context(t)
  );
  assert.equal(response.status, 409);
  assert.equal(body(response).code, 'SETTINGS_BLOCKED');
  assert.match(
    (body(response).fields as { conflicts: string }).conflicts,
    /Team C hat schon Besuche abgehakt/
  );
  await assert.rejects(
    saveNikolausSettings(fewerTeams, etag, 'staff', NOW, {
      acceptConflicts: ['anything'],
    }),
    (error: unknown) => (error as { acceptable: boolean }).acceptable === false
  );
});

dbTest('a booking whose slot was removed still counts for its e-mail address', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const { booking } = await insertBooking('2026-12-05T17:00');
  const old = await insertBooking('2025-12-05T17:00');
  const { etag } = await loadNikolausSettings();
  const later = settings({
    days: [{ ...TEST_SETTINGS.days[0], start: '18:00' }, TEST_SETTINGS.days[1]],
  });
  let shown: string[] = [];
  await assert.rejects(saveNikolausSettings(later, etag, 'staff', NOW), (error: unknown) => {
    shown = (error as { conflicts: string[] }).conflicts;
    return true;
  });
  await saveNikolausSettings(later, etag, 'staff', NOW, { acceptConflicts: shown });

  // Until the team moves it, the family cannot book a second slot and still gets its link
  assert.equal((await findActiveBookingByEmail(booking.email, undefined, NOW))?.id, booking.id);
  // Past seasons do not count
  assert.equal(await findActiveBookingByEmail(old.booking.email, undefined, NOW), undefined);
});

dbTest('a reservation whose slot was removed can still be confirmed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(mails, 'sendBookingConfirmedMail', async () => undefined);
  const { booking, token } = await insertBooking('2026-12-05T17:00', {
    status: 'Ausstehend',
    reserved_until: new Date(NOW.getTime() + 60 * 60_000),
  });
  const { etag } = await loadNikolausSettings();
  const later = settings({
    days: [{ ...TEST_SETTINGS.days[0], start: '18:00' }, TEST_SETTINGS.days[1]],
  });
  let shown: string[] = [];
  await assert.rejects(saveNikolausSettings(later, etag, 'staff', NOW), (error: unknown) => {
    shown = (error as { conflicts: string[] }).conflicts;
    return true;
  });
  await saveNikolausSettings(later, etag, 'staff', NOW, { acceptConflicts: shown });

  // Confirmed, it stays among the bookings the team moves after talking to the family
  const response = await ConfirmNikolausBookingEndpoint(
    new HttpRequest({
      method: 'POST',
      url: 'http://localhost/api/nikolaus/manage/confirm',
      body: { string: JSON.stringify({ token, etag: booking.etag }) },
    }),
    context(t)
  );
  assert.equal(response.status, 200);
  assert.equal((await getBooking(booking.id))?.status, 'Bestaetigt');
  // The family sees its time and that the team arranges a new one
  const info = response.jsonBody as { slot: { time: string } | null; slotRemoved: boolean };
  assert.equal(info.slot?.time, '17:00');
  assert.equal(info.slotRemoved, true);
});

dbTest('the link of a booking whose slot was removed can be sent again', async (t) => {
  setupSharedState(t);
  useAltcha(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(mailQuota, 'reserveNikolausMailQuota', async () => ({}) as NikolausMailPermit);
  const sent = t.mock.method(mails, 'sendManageLinkMail', async () => undefined);
  await insertBooking('2026-12-05T17:00', { email: 'removed@example.test' });
  const { etag } = await loadNikolausSettings();
  const later = settings({
    days: [{ ...TEST_SETTINGS.days[0], start: '18:00' }, TEST_SETTINGS.days[1]],
  });
  let shown: string[] = [];
  await assert.rejects(saveNikolausSettings(later, etag, 'staff', NOW), (error: unknown) => {
    shown = (error as { conflicts: string[] }).conflicts;
    return true;
  });
  await saveNikolausSettings(later, etag, 'staff', NOW, { acceptConflicts: shown });

  const response = await ResendNikolausLinkEndpoint(
    new HttpRequest({
      method: 'POST',
      url: 'http://localhost/api/nikolaus/manage/resend-link',
      body: {
        string: JSON.stringify({ email: 'removed@example.test', altcha: await solvedAltcha() }),
      },
    }),
    context(t)
  );
  assert.equal(response.status, 200);
  assert.equal(sent.mock.callCount(), 1);
  // The mail names the slot the family booked, rebuilt although it is no longer offered
  const [mail] = sent.mock.calls[0].arguments;
  assert.equal(mail?.slotRemoved, true);
  assert.deepEqual(mail?.slot, {
    key: '2026-12-05T17:00',
    date: '2026-12-05',
    time: '17:00',
    endTime: '17:30',
    capacity: 0,
  });
});

test('only active bookings of a removed slot are told that the team gets in touch', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  // 5 December starts at 18:00 now; the bookings were made for 17:00
  const config = settings({
    days: [{ ...TEST_SETTINGS.days[0], start: '18:00' }, TEST_SETTINGS.days[1]],
  });
  const base = { slotKey: '2026-12-05T17:00', geo: {} } as unknown as NikolausBooking;
  const info = (booking: Partial<NikolausBooking>) =>
    toPublicBookingInfo({ ...base, ...booking }, config);

  const confirmed = info({ status: 'Bestaetigt' });
  assert.equal(confirmed.slotRemoved, true);
  assert.equal(confirmed.slot?.time, '17:00');
  assert.equal(info({ status: 'Storniert' }).slotRemoved, false);
  assert.equal(
    info({ status: 'Ausstehend', reservedUntil: new Date(NOW.getTime() - 60 * 60_000) })
      .slotRemoved,
    false
  );
});
