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

test('editing stages preserves rich calendar descriptions and attachments', async () => {
  const { calendarEditor } = await import('./aktionen-kalender');
  const description = '<p>Am <strong>Treffpunkt</strong></p>';
  bindSession('test', null);
  globalThis.fetch = async (input, options) => {
    expect(String(input)).toEndWith('/pflege/aktionen/38');
    expect(options?.method).toBe('PATCH');
    expect(JSON.parse(String(options?.body))).toMatchObject({
      etag: '"2"', campflowId: 'evt_38', description, stufen: ['Leitende'], downloadIds: ['d_38'],
    });
    return new Response(null, { status: 204 });
  };
  const editor = calendarEditor(['Leitende', 'Rover'], {
    id: '38', etag: '"2"', campflowId: 'evt_38', title: 'Lager',
    stufen: ['Rover'], description, downloadIds: ['d_38'],
    start: '2027-08-03', end: '2027-08-09', link: '',
  });
  const initial = Object.fromEntries(editor.fields?.map(({ key, initial }) => [key, initial ?? '']) ?? []);
  expect(initial.description).toBe('Am Treffpunkt');
  await editor.run({ ...initial, stage0: 'yes', stage1: 'no' });
});
