import assert from 'node:assert/strict';
import { HttpRequest } from '@azure/functions';
import { ConfirmNikolausBookingEndpoint } from '../endpoints/nikolaus-manage-confirm';
import * as mails from '../lib/nikolaus-mails';
import { NikolausSteuerungSave } from '../endpoints/intern-nikolaus-steuerung';
import { getDb } from '../lib/db';
import type { NikolausSettings } from '../lib/nikolaus-config';
import { getNikolausSlots } from '../lib/nikolaus-config';
import { findActiveBookingByEmail, getBooking } from '../lib/nikolaus-bookings';
import { loadNikolausSettings, saveNikolausSettings } from '../lib/nikolaus-settings';
import { NikolausStateConflictError } from '../lib/nikolaus-state';
import { getDispoRows, setDispoVisited } from '../lib/nikolaus-dispo-list';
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
    assert.deepEqual(rebuilds, ['nikolaus']);
    assert.deepEqual((await loadNikolausSettings()).settings.days, fewerTeams.days);
    // Bookings and plans stay; the team moves them afterwards
    assert.equal((await getDb().selectFrom('nikolaus.booking').selectAll().execute()).length, 2);
    assert.equal(
      (await getDb().selectFrom('nikolaus.dispo_visit').selectAll().execute()).length,
      1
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

    // The removed team can no longer check off its visit
    const [row] = await getDispoRows('2026-12-06');
    await assert.rejects(setDispoVisited(row, true, NOW.toISOString()), NikolausStateConflictError);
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

dbTest('a team cannot be removed once its visit day has begun', async (t) => {
  // 5 December, 17:30 in Berlin: the teams set off at 17:00
  const evening = new Date('2026-12-05T16:30:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: evening });
  const { booking } = await insertBooking('2026-12-05T18:00');
  await insertDispo(booking.id, '2026-12-05', { team: 'B', slotKey: '2026-12-05T18:00' });
  const { etag } = await loadNikolausSettings();
  const fewerTeams = settings({
    days: [{ ...TEST_SETTINGS.days[0], teams: 1 }, TEST_SETTINGS.days[1]],
  });
  await assert.rejects(
    saveNikolausSettings(fewerTeams, etag, 'staff', evening, { acceptConflicts: ['x'] }),
    (error: unknown) =>
      (error as { acceptable: boolean }).acceptable === false &&
      (error as { conflicts: string[] }).conflicts.some((c) => /Team B ist schon unterwegs/.test(c))
  );
  // Moving the start of the day first does not get around it
  const later = settings({
    days: [{ ...TEST_SETTINGS.days[0], start: '19:00' }, TEST_SETTINGS.days[1]],
  });
  let shown: string[] = [];
  await assert.rejects(saveNikolausSettings(later, etag, 'staff', evening), (error: unknown) => {
    shown = (error as { conflicts: string[] }).conflicts;
    return true;
  });
  await saveNikolausSettings(later, etag, 'staff', evening, { acceptConflicts: shown });
  const { etag: next } = await loadNikolausSettings();
  await assert.rejects(
    saveNikolausSettings(
      settings({ days: [{ ...later.days[0], teams: 1 }, TEST_SETTINGS.days[1]] }),
      next,
      'staff',
      evening,
      { acceptConflicts: ['x'] }
    ),
    (error: unknown) => (error as { acceptable: boolean }).acceptable === false
  );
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
});
