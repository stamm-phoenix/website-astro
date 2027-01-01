import { afterEach, describe, expect, test } from 'bun:test';
import type { AnwesenheitTermin } from 'api/lib/anwesenheit-model';
import type { AbgleichPaar, AbgleichPerson } from 'api/lib/nami-abgleich-model';
import { bindSession } from '../../connection/api';
import { attendanceMonths } from './anwesenheit-statistik';
import { attendanceSnapshot, cancellationEntries, suggestedDate } from './anwesenheit';
import { plainHtml as descriptionText } from '../plainText';
import { noticeState } from './gruppenstunden';
import { people } from './index';
import { memberStages, membersView, membershipStatus } from './mitglieder';
import { needsReview } from './nami-abgleich';

const termin: AnwesenheitTermin = {
  stufe: 'Rover',
  date: '2026-03-29',
  editable: true,
  etag: '"termin-1"',
  notes: '',
  cancelled: false,
  markedAbsent: true,
  children: [
    { kind: 'stufe', id: 'per_Z', firstName: 'Alex', lastName: 'Fall', status: 'anwesend' },
    { kind: 'stufe', id: 'per_A', firstName: 'Mika', lastName: 'Fall', status: 'entschuldigt' },
    { kind: 'stufe', id: 'per_B', firstName: 'Sascha', lastName: 'Fall', status: 'abwesend' },
  ],
  guests: [
    { id: '2', name: 'Kim' },
    { id: '11', name: 'Toni' },
  ],
  anonymized: 1,
  anonymizedExcused: 0,
  anonymizedGuests: 1,
};

describe('Anwesenheit', () => {
  test('suggests the most recent matching weekday across a DST change', () => {
    expect(suggestedDate('Freitags', '2026-03-29')).toBe('2026-03-27');
    expect(suggestedDate('Freitags', '2026-03-27')).toBe('2026-03-27');
    expect(suggestedDate('', '2026-03-27')).toBe('2026-03-27');
  });

  test('counts cancelled meetings separately in the last twelve months', () => {
    const held = {
      stufe: 'Rover' as const,
      date: '2026-03-08',
      members: 3,
      excused: 1,
      guests: 1,
      notes: '',
      cancelled: false,
    };
    expect(
      attendanceMonths(
        [
          held,
          { ...held, date: '2026-03-15', members: 6 },
          { ...held, date: '2026-03-22', cancelled: true },
          { ...held, date: '2025-03-30' },
        ],
        '2026-03-29',
      ),
    ).toEqual([
      {
        title: 'März 2026',
        subtitle: '2 stattgefunden · 1 ausgefallen',
        detail: 'Ø 4,5 Kinder · 2 entschuldigt · 2 Gäste',
      },
    ]);
  });

  test('sends the canonical destructive-write state without unmarked children', () => {
    expect(cancellationEntries(termin)).toBe(6);
    expect(attendanceSnapshot(termin)).toBe(
      '[[["per_A","entschuldigt"],["per_Z","anwesend"]],[["11","Toni"],["2","Kim"]],true,1,0,1]',
    );
  });
});

describe('Gruppenstunden', () => {
  test('renders public instructions as text and treats the notice end date as inclusive', () => {
    expect(
      descriptionText('<p>Vor der Tür &amp; im Hof</p><p>Bitte &lt;10 Minuten warten</p>'),
    ).toBe('Vor der Tür & im Hof\nBitte <10 Minuten warten');
    const notice = {
      startDate: '2026-03-27',
      endDate: '2026-03-28',
      message: 'Treffpunkt im Hof',
      location: '',
      time: '',
    };
    expect(noticeState(notice, '2026-03-26')).toBe('Geplant');
    expect(noticeState(notice, '2026-03-28')).toBe('Aktiv');
    expect(noticeState(notice, '2026-03-29')).toBe('Abgelaufen');
  });
});

describe('Mitglieder', () => {
  test('recognizes stage aliases and treats entry and exit dates correctly', () => {
    expect(memberStages(['🟠 Wölfling', 'Wös', 'Jupfi*in', 'Vorstand'])).toEqual([
      'Wölflinge',
      'Jungpfadfinder',
    ]);
    expect(membershipStatus({ id: '1', join_date: '2026-03-29' }, '2026-03-28')).toBe('future');
    expect(membershipStatus({ id: '1', leave_date: '2026-03-29' }, '2026-03-29')).toBe('former');
  });

  test('looks up names without accents and renders allowlisted member fields', async () => {
    const view = membersView(
      {
        loadedAt: '2026-03-29T10:00:00Z',
        columns: [
          {
            id: 'col_1',
            name: 'Konfession',
            type: 'text',
            allowed_values: null,
            external_id: null,
          },
        ],
        persons: [
          {
            id: 'per_1',
            name: { first_name: 'Jörg', last_name: 'Müller' },
            primary_email: 'joerg@example.test',
            health: 'VERTRAULICH',
            notes: 'VERTRAULICH',
            bank_account: 'VERTRAULICH',
            col_1: 'Keine',
          },
        ],
      },
      '2026-03-29',
    );
    const result = await view.actions?.[0].run({ query: 'jorg muller' });
    if (!result || typeof result === 'string') throw new Error('Suchergebnis fehlt.');
    expect(result.rows.map((row) => row.title)).toEqual(['Jörg Müller']);
    const detail = await result.rows[0].open?.();
    expect(detail?.rows).toEqual([
      { title: 'E-Mail', detail: 'joerg@example.test' },
      { title: 'Konfession', detail: 'Keine' },
    ]);
  });
});

test('NaMi flags weak assignments and missing fields', () => {
  const person: AbgleichPerson = {
    id: '1',
    vorname: 'Mika',
    nachname: 'Test',
    geburtsdatum: null,
    mitgliedsnummer: '',
    aktiv: true,
    gruppen: [],
  };
  const pair: AbgleichPaar = {
    nami: person,
    campflow: person,
    verbindung: 'mitgliedsnummer',
    felder: [],
  };
  expect(needsReview(pair)).toBe(false);
  expect(needsReview({ ...pair, verbindung: 'name' })).toBe(true);
  expect(
    needsReview({
      ...pair,
      felder: [{ feld: 'ort', label: 'Ort', nami: '', campflow: 'Testort', gleich: null }],
    }),
  ).toBe(true);
});

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  bindSession(null, null);
});

test('attendance loads a real module path and deletes only the displayed version and snapshot', async () => {
  bindSession('test', null);
  const calls: { path: string; method?: string; etag?: string; body?: string }[] = [];
  globalThis.fetch = (async (
    input: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
    const path = new URL(String(input)).pathname;
    calls.push({
      path,
      method: options?.method,
      etag: new Headers(options?.headers).get('If-Match') ?? undefined,
      body: typeof options?.body === 'string' ? options.body : undefined,
    });
    if (options?.method === 'DELETE') return new Response(null, { status: 204 });
    if (path === '/api/intern/anwesenheit') {
      return Response.json({
        today: termin.date,
        stufen: [{ stufe: 'Rover', slug: 'rover', weekday: '', time: '' }],
        ownStufen: ['Rover'],
        meetings: [],
      });
    }
    return Response.json(termin);
  }) as typeof fetch;

  const start = await people('test').anwesenheit();
  const group = await start.rows[0].open?.();
  const meeting = await group?.rows[0].open?.();
  const remove = meeting?.actions?.find((action) => action.label === 'Erfassten Termin löschen');
  expect(remove?.confirm).toBeTruthy();
  expect(await remove?.run({})).toBe('Termin gelöscht.');
  expect(calls.at(-1)).toEqual({
    path: '/api/intern/pflege/anwesenheit/rover/2026-03-29',
    method: 'DELETE',
    etag: '"termin-1"',
    body: JSON.stringify({ attendance: attendanceSnapshot(termin) }),
  });
});
