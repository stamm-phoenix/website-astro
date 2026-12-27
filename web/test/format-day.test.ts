import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDay } from '../src/lib/format';

const midnightInBerlin = '2026-12-31T23:30:00Z';

test('default and event formats use the Berlin calendar day', () => {
  const date = new Date(midnightInBerlin);
  assert.equal(formatDay(midnightInBerlin), '01.01.2027');
  assert.equal(formatDay(date, { month: 'long' }), 'Januar');
  assert.equal(formatDay(date, { month: 'short' }), 'Jan');
  assert.equal(formatDay(date, { day: 'numeric' }), '1');
  assert.equal(
    formatDay(date, { year: 'numeric', month: 'long', weekday: 'long', day: '2-digit' }),
    'Freitag, 01. Januar 2027'
  );
  assert.equal(formatDay('2027-01-01', { day: 'numeric' }), '1');
});

test('custom Intl options still apply, while Berlin overrides the requested time zone', () => {
  const options = { month: 'long', timeZone: 'America/Los_Angeles' } as const;
  assert.equal(formatDay(midnightInBerlin, options), 'Januar');

  const custom = { ...options, calendar: 'islamic', numberingSystem: 'arab' };
  const expected = new Intl.DateTimeFormat('de-DE', {
    ...custom,
    timeZone: 'Europe/Berlin',
  }).format(new Date(midnightInBerlin));
  assert.equal(formatDay(midnightInBerlin, custom), expected);
  assert.equal(formatDay(midnightInBerlin, options), 'Januar');
});

test('invalid dates and incompatible Intl options still throw', () => {
  assert.throws(() => formatDay('invalid', { month: 'long' }), RangeError);
  assert.throws(() => formatDay(new Date(NaN), { month: 'long' }), RangeError);
  assert.throws(
    () => formatDay(midnightInBerlin, { dateStyle: 'medium', month: 'long' }),
    TypeError
  );
});
