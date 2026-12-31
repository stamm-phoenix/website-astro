import assert from 'node:assert/strict';
import test from 'node:test';
import { stufeFeed } from '../dev/mock-data/aktionenFeeds';
import { aktionen } from '../dev/mock-data/content';

test('the demo feed includes public meeting points and folds long lines like the API', (t) => {
  const event = {
    id: 'public-rover',
    title: 'Roverrunde '.repeat(12),
    start: '2027-01-02',
    end: '2027-01-02',
    stufen: ['Rover'],
    meetingPoint: 'Bahnhof',
  };
  aktionen.push(event);
  t.after(() => {
    aktionen.splice(aktionen.indexOf(event), 1);
  });

  const calendar = stufeFeed('rover')!.body;
  assert.match(calendar, /\r\nLOCATION:Bahnhof\r\n/);
  assert.ok(calendar.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
});
