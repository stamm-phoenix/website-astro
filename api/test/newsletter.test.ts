import assert from 'node:assert/strict';
import test from 'node:test';
import { newsletterHtml, newsletterWeek } from '../lib/newsletter';

test('Sunday starts at 18:00 Berlin in both seasons, with retries later that evening', () => {
  assert.equal(newsletterWeek(new Date('2026-12-20T16:59Z')), null);
  assert.equal(newsletterWeek(new Date('2026-12-20T17:00Z')), '2026-12-20');
  assert.equal(newsletterWeek(new Date('2026-07-12T16:00Z')), '2026-07-12');
  assert.equal(newsletterWeek(new Date('2026-07-12T20:30Z')), '2026-07-12');
  assert.equal(newsletterWeek(new Date('2026-07-13T16:00Z')), null);
});
test('mail links are local and plain text is escaped', () => {
  const html = newsletterHtml([{ text: 'A & B', href: '/leitendenbereich/belege' }]);
  assert.match(html, /A &amp; B/);
  assert.match(html, /\/leitendenbereich\/belege"/);
  assert.throws(() => newsletterHtml([{ text: 'Test', href: '//example.org' }]));
});
