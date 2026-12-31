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
