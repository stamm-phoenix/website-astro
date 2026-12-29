import assert from 'node:assert/strict';
import test from 'node:test';
import { dateToLocalParts, isBookingClosed, slotKeyToDate } from '../lib/nikolaus-config';

test('Berlin midnight formats as 00:00 and closes booking for the new day', () => {
  for (const [date, beforeMidnight, midnight] of [
    ['2026-07-01', '2026-06-30T21:59:59Z', '2026-06-30T22:00:00Z'],
    ['2026-12-05', '2026-12-04T22:59:59Z', '2026-12-04T23:00:00Z'],
  ]) {
    const instant = new Date(midnight);
    assert.deepEqual(dateToLocalParts(instant), { date, time: '00:00' });
    assert.deepEqual(slotKeyToDate(`${date}T00:00`), instant);
    assert.equal(isBookingClosed(date, new Date(beforeMidnight)), false);
    assert.equal(isBookingClosed(date, instant), true);
  }
});

test('Berlin slot conversion preserves the spring clock change and missing hour', () => {
  for (const [time, utc] of [
    ['01:59', '2026-03-29T00:59:00Z'],
    ['02:30', '2026-03-29T01:30:00Z'],
    ['03:00', '2026-03-29T01:00:00Z'],
  ]) {
    assert.deepEqual(slotKeyToDate(`2026-03-29T${time}`), new Date(utc));
  }
});

test('Berlin slot conversion uses the later instant in the repeated autumn hour', () => {
  const date = '2026-10-25';
  const time = '02:30';
  const earlier = new Date('2026-10-25T00:30:00Z');
  const later = new Date('2026-10-25T01:30:00Z');
  assert.deepEqual(dateToLocalParts(earlier), { date, time });
  assert.deepEqual(dateToLocalParts(later), { date, time });
  assert.deepEqual(slotKeyToDate(`${date}T${time}`), later);
});
