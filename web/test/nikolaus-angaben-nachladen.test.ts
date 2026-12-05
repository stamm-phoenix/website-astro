import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideCatchUp } from '../src/lib/nikolausStaffDetailsCatchUp';
import type { CatchUpInput } from '../src/lib/nikolausStaffDetailsCatchUp';
import { validateDetailsForm } from '../src/lib/nikolausForm';
import { staffDetailsForm } from '../src/lib/nikolausStaffDetails';
import type { NikolausDetailsForm, StaffNikolausBooking } from '../src/lib/types/nikolaus';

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
    location: null,
    reservedUntil: null,
    confirmedAt: null,
    changedAt: null,
    internalTags: [],
    ...extra,
  };
}

const CURRENT = booking();
/** The leader moved the visit; the phone keyboard left a space at the end. */
const FORM: NikolausDetailsForm = { ...staffDetailsForm(DETAILS), street: 'Bergweg 12 ' };

function decide(patch: Partial<CatchUpInput>) {
  return decideCatchUp({
    current: CURRENT,
    fresh: CURRENT,
    form: FORM,
    sent: validateDetailsForm(FORM).details,
    noAnswerNow: false,
    noAnswerBefore: false,
    ...patch,
  });
}

test('a booking that is gone or no longer active stops with nothing saved', () => {
  assert.match(
    (decide({ fresh: undefined }) as { error: string }).error,
    /gibt es nicht mehr.*nicht gespeichert/
  );
  const cancelled = decide({ fresh: booking({ etag: 'v2', status: 'cancelled' }) });
  assert.equal(cancelled.kind, 'stop');
  assert.match((cancelled as { error: string }).error, /nicht gespeichert/);
});

test('no answer and the same version: nothing is written yet, but it may still land', () => {
  const outcome = decide({ noAnswerNow: true, noAnswerBefore: true });
  assert.equal(outcome.kind, 'stop');
  assert.match((outcome as { error: string }).error, /^Bisher ist nichts gespeichert/);
});

test('the input is stored after a save without an answer: saved after all', () => {
  const fresh = booking({ etag: 'v2', street: 'Bergweg 12' });
  assert.equal(decide({ fresh, noAnswerNow: true, noAnswerBefore: true }).kind, 'savedAfterAll');
  // Also when the write landed after the time limit and the retry got the conflict
  assert.equal(decide({ fresh, noAnswerBefore: true }).kind, 'savedAfterAll');
});

test('someone else saved exactly this input: nothing of the leader was saved or sent', () => {
  const outcome = decide({ fresh: booking({ etag: 'v2', street: 'Bergweg 12' }) });
  assert.equal(outcome.kind, 'alreadyAsEntered');
  assert.match((outcome as { error: string }).error, /nichts gespeichert und keine E-Mail/);
});

test('other changes meanwhile are merged under the leader’s input', () => {
  const outcome = decide({ fresh: booking({ etag: 'v2', phone: '0171 9999999' }) });
  assert.equal(outcome.kind, 'merged');
  if (outcome.kind !== 'merged') return;
  assert.equal(outcome.form.phone, '0171 9999999');
  assert.equal(outcome.form.street, 'Bergweg 12 ');
  assert.equal(outcome.error, null);
  assert.match(outcome.notice ?? '', /inzwischen geändert: Telefon/);
  // A field both sides changed is an error to look at
  const both = decide({ fresh: booking({ etag: 'v2', street: 'Talweg 3' }) });
  assert.equal(both.kind, 'merged');
  if (both.kind === 'merged') assert.match(both.error ?? '', /Bei Straße steht deine Eingabe/);
});

test('without a valid input the state is merged, never taken as saved', () => {
  const invalid = { ...FORM, postalCode: '12' };
  const outcome = decide({
    form: invalid,
    sent: validateDetailsForm(invalid).details,
    fresh: booking({ etag: 'v2' }),
    noAnswerBefore: true,
  });
  assert.equal(outcome.kind, 'merged');
});
