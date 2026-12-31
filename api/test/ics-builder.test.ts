import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIcs } from '../lib/ics-builder';

test('calendar lines fit 75 UTF-8 bytes and unfold without losing titles or links', () => {
  const title = `${'a'.repeat(64)}🏕️ ${'Wölflinge '.repeat(8).trim()}`;
  const link = `https://example.com/anmeldung/${'lager-'.repeat(20)}2027`;
  const calendar = buildIcs(
    [
      {
        id: '1',
        title,
        start: '2027-05-14',
        end: '2027-05-16',
        campflow_link: link,
        stufen: ['Leitende'],
      },
    ],
    'DPSG Stamm Phoenix - Leitende'
  );

  const transmitted = Buffer.from(calendar, 'utf8').toString('utf8');
  for (const line of transmitted.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `overlong line: ${line}`);
  }

  const unfolded = transmitted.replace(/\r\n[ \t]/g, '').split('\r\n');
  assert.ok(unfolded.includes(`SUMMARY:${title}`));
  assert.ok(unfolded.includes(`URL:${link}`));
  assert.deepEqual(unfolded.slice(-2), ['END:VCALENDAR', '']);
});

test('calendar apps get the meeting point as one location, including punctuation and line breaks', () => {
  const event = { id: '2', title: 'Ausflug', start: '2027-03-28', end: '2027-03-28', stufen: [] };
  const calendar = buildIcs(
    [
      { ...event, meetingPoint: 'Bahnhof, Gleis 1; Süd\r\nBei der Uhr\rEingang A' },
      { ...event, id: '3' },
    ],
    'DPSG Stamm Phoenix'
  );

  const lines = calendar.replace(/\r\n /g, '').split('\r\n');
  assert.deepEqual(
    lines.filter((line) => line.startsWith('LOCATION:')),
    ['LOCATION:Bahnhof\\, Gleis 1\\; Süd\\nBei der Uhr\\nEingang A']
  );
});

test('a one-day event lasts until the next date across the switch to summer time', (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = 'Europe/Berlin';
  const event = { id: '4', title: 'Ausflug', start: '2027-03-28', end: '2027-03-28', stufen: [] };
  const lines = buildIcs([event], 'DPSG Stamm Phoenix').split('\r\n');
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20270328'));
  assert.ok(lines.includes('DTEND;VALUE=DATE:20270329'));
});

test('the anonymous staff calendar omits non-public meeting points', () => {
  const event = {
    id: '5',
    title: 'Runde',
    start: '2027-01-02',
    end: '2027-01-02',
    stufen: ['Leitende'],
    meetingPoint: 'Privat',
  };
  assert.doesNotMatch(buildIcs([event], 'Leitende'), /LOCATION:|Privat/);
});
