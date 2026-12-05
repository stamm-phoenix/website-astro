import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  detailsNotice,
  editedFields,
  classifySaveError,
  isVisitDayOver,
  mergeDetailsForm,
  staffDetailsForm,
} from '../src/lib/nikolausStaffDetails';
import type { StaffNikolausBooking } from '../src/lib/types/nikolaus';
import { ApiError } from '../src/lib/apiError';

const DETAILS = {
  familyName: 'Huber',
  email: 'huber@example.org',
  phone: '0171 1234567',
  street: 'Hauptstraße 1',
  postalCode: '83620',
  city: 'Feldkirchen',
  addressNotes: '',
  childrenCount: 2,
  withKrampus: false,
  hidingPlace: 'Vor der Tür',
  notes: '',
};

function booking(extra: Partial<StaffNikolausBooking> = {}): StaffNikolausBooking {
  return {
    ...DETAILS,
    id: '101',
    etag: 'v1',
    slotKey: '2026-12-05T17:00',
    status: 'confirmed',
    location: { lat: 47.9, lon: 11.8, approximate: false },
    reservedUntil: null,
    confirmedAt: null,
    changedAt: null,
    internalTags: [],
    ...extra,
  };
}

describe('merging the leader’s edits with a change saved meanwhile', () => {
  const base = staffDetailsForm(DETAILS);

  test('keeps the other change and puts the leader’s edits on top', () => {
    const form = { ...base, street: 'Bergweg 12', childrenCount: 3 };
    const current = { ...base, phone: '0171 9999999' };
    const merged = mergeDetailsForm(base, form, current);
    assert.deepEqual(merged.form, {
      ...base,
      street: 'Bergweg 12',
      childrenCount: 3,
      phone: '0171 9999999',
    });
    assert.deepEqual(merged.changedMeanwhile, ['phone']);
    assert.deepEqual(merged.overlapping, []);
  });

  test('reports a field both sides changed differently and keeps the leader’s value', () => {
    const form = { ...base, street: 'Bergweg 12' };
    const current = { ...base, street: 'Talweg 3' };
    const merged = mergeDetailsForm(base, form, current);
    assert.equal(merged.form.street, 'Bergweg 12');
    assert.deepEqual(merged.overlapping, ['street']);
    // The same value on both sides is no conflict
    assert.deepEqual(
      mergeDetailsForm(base, form, { ...base, street: 'Bergweg 12' }).overlapping,
      []
    );
  });

  test('a number typed as text counts as unchanged', () => {
    const typed = { ...base, childrenCount: '2' as unknown as number };
    assert.deepEqual(editedFields(base, typed), []);
    assert.deepEqual(editedFields(base, { ...base, withKrampus: 'ja' }), ['withKrampus']);
  });
});

describe('the result of a saved change', () => {
  test('confirms the mail to the family', () => {
    const notice = detailsNotice({
      booking: booking({ phone: '0171 9999999' }),
      previous: booking(),
      mailSent: true,
      noticeSent: null,
    });
    assert.deepEqual(notice, {
      kind: 'success',
      text: 'Angaben von Familie Huber geändert, E-Mail gesendet.',
    });
  });

  test('asks the leader to inform the family when a mail failed', () => {
    const notice = detailsNotice({
      booking: booking({ email: 'neu@example.org' }),
      previous: booking(),
      mailSent: false,
      noticeSent: false,
    });
    assert.equal(notice.kind, 'warning');
    assert.match(notice.text, /Bitte informiere die Familie selbst/);
    assert.match(notice.text, /bisherige Adresse huber@example\.org/);
  });

  test('a new address asks to check the map and the route', () => {
    const moved = { street: 'Bergweg 12', city: 'Bruckmühl' };
    const found = detailsNotice({
      booking: booking(moved),
      previous: booking(),
      mailSent: true,
      noticeSent: null,
    });
    assert.equal(found.kind, 'success');
    assert.match(found.text, /Prüfe die Route in der Dispo/);
    const missing = detailsNotice({
      booking: booking({ ...moved, location: null }),
      previous: booking(),
      mailSent: true,
      noticeSent: null,
    });
    assert.equal(missing.kind, 'warning');
    assert.match(missing.text, /auf der Karte nicht gefunden/);
  });
});

test('the details can be changed until the end of the visit day', () => {
  const now = new Date('2026-12-06T10:00:00+01:00');
  assert.equal(isVisitDayOver('2026-12-05T20:30', now), true);
  assert.equal(isVisitDayOver('2026-12-06T17:00', now), false);
  assert.equal(isVisitDayOver('2026-12-06T08:00', now), false);
});

test('a failed mail with the new link tells how the family gets one', () => {
  const failed = {
    booking: booking({ email: 'neu@example.org' }),
    previous: booking(),
    mailSent: false,
    noticeSent: true,
    linkMissing: true,
  };
  const open = detailsNotice({ ...failed, linkRequestOpen: true });
  assert.equal(open.kind, 'warning');
  assert.match(open.text, /unter „Schon gebucht\?“ mit ihrer neuen E-Mail-Adresse anfordern/);
  const closed = detailsNotice({ ...failed, linkRequestOpen: false });
  assert.match(closed.text, /admin@stamm-phoenix\.de/);
});

test('a save whose answer got lost asks the leader to inform the family', () => {
  const notice = detailsNotice({
    booking: booking({ email: 'neu@example.org' }),
    previous: booking(),
    mailSent: false,
    noticeSent: null,
    mailUnknown: true,
  });
  assert.equal(notice.kind, 'warning');
  assert.match(notice.text, /Ob die Familie die E-Mail bekommen hat, ist unklar/);
  assert.match(notice.text, /admin@stamm-phoenix\.de/);
  assert.doesNotMatch(notice.text, /konnte aber nicht gesendet werden/);
});

test('only a clear refusal counts as nothing saved', () => {
  assert.equal(classifySaveError(new ApiError(409, 'Geändert', { code: 'CONFLICT' })), 'conflict');
  assert.equal(classifySaveError(new ApiError(400, 'Ungültig', { code: 'INVALID' })), 'refused');
  assert.equal(classifySaveError(new ApiError(401, 'Abgemeldet')), 'refused');
  assert.equal(classifySaveError(new ApiError(503, 'Wartung', { code: 'MAINTENANCE' })), 'refused');
  // A time limit, a crash or a lost connection may come after the write
  assert.equal(classifySaveError(new ApiError(0, 'Zeit um', { code: 'TIMEOUT' })), 'unknown');
  assert.equal(classifySaveError(new ApiError(500, 'Fehler', { unexplained: true })), 'unknown');
  assert.equal(classifySaveError(new ApiError(502, 'Gateway')), 'unknown');
  assert.equal(classifySaveError(new TypeError('Failed to fetch')), 'unknown');
});
