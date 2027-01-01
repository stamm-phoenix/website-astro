import { afterEach, expect, test } from 'bun:test';
import { bindSession } from '../../connection/api';
import { aktionen } from './aktionen';

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
  bindSession(null, null);
});

test('the calendar remains readable when CampFlow is unavailable', async () => {
  bindSession('test', null);
  globalThis.fetch = async (url) => String(url).endsWith('/pflege/aktionen')
    ? Response.json({ items: [{ title: 'Lager', start: '2027-08-03', end: '2027-08-09' }] })
    : new Response(null, { status: 503 });
  const result = await aktionen();
  expect(result.description).toContain('CampFlow');
  expect(result.rows.map((row) => row.title)).toEqual(['Lager']);
});

test('calendar failure keeps CampFlow events, failure of both sources shows the retry state', async () => {
  bindSession('test', null);
  globalThis.fetch = async (url) => String(url).endsWith('/pflege/aktionen')
    ? new Response(null, { status: 503 })
    : Response.json([{ id: '4711', title: 'Wochenende', start_date: '2027-08-04' }]);
  const result = await aktionen();
  expect(result.description).toContain('Kalender');
  expect(result.rows.map((row) => row.title)).toEqual(['Wochenende']);
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await expect(aktionen()).rejects.toThrow();
});
