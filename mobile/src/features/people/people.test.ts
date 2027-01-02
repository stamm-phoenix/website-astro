import { afterEach, describe, expect, test } from 'bun:test';
import type { AnwesenheitTermin } from 'api/lib/anwesenheit-model';
import type { AbgleichPaar, AbgleichPerson } from 'api/lib/nami-abgleich-model';
import type { StaffSchnupperAnfrage } from 'api/lib/schnupper-model';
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
    expect(attendanceMonths([{ ...held, members: 1 }])[0].detail).toBe('Ø 1 Kind · 1 entschuldigt · 1 Gast');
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
        bar: 1,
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
        meetings: [{
          stufe: termin.stufe, date: termin.date, notes: '', cancelled: false,
          members: 1, excused: 1, guests: 2,
        }],
      });
    }
    return Response.json(termin);
  }) as typeof fetch;

  const start = await people('test').anwesenheit();
  const group = await start.rows[0].open?.();
  const meeting = await group?.rows[0].open?.();
  const history = await group?.rows.find(({ title }) => title === 'Verlauf & Statistik')?.open?.();
  const entry = await history?.rows.find(({ title }) => title === '29.03.2026')?.open?.();
  expect(entry?.rows).toContainEqual({ title: 'Gäste', subtitle: '3', detail: 'Kim\nToni' });
  expect(entry?.rows.some(({ title }) => title === 'Bearbeiten')).toBe(true);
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

test('CampFlow suggestions require confirmation and save only unambiguous matches', async () => {
  bindSession('test', null);
  const calls: { method?: string; body: unknown }[] = [];
  globalThis.fetch = (async (_input, options) => {
    if (options?.method === 'POST') {
      calls.push({ method: options.method, body: JSON.parse(String(options.body)) });
      return Response.json({ id: 1 });
    }
    return Response.json({
      personen: [],
      leitende: [
        { name: 'Kim Fall', login: 'kim@example.test' },
        { name: 'Alex Fall', login: 'alex@example.test' },
      ],
      campflow: [
        { id: 'per_Kim', firstName: 'Kim', lastName: 'Fall', groups: [], ausgetreten: false },
        { id: 'per_Alex', firstName: 'Alex', lastName: 'Fall', groups: [], ausgetreten: false },
        { id: 'per_Alex2', firstName: 'Alex', lastName: 'Fall', groups: [], ausgetreten: false },
      ],
    });
  }) as typeof fetch;
  const view = await people('test').personen();
  const apply = view.actions?.find(({ label }) => label.includes('Vorschlag übernehmen'));
  expect(apply?.confirm).toBe('Kim Fall → Kim Fall');
  expect(calls).toEqual([]);
  expect(await apply?.run({})).toBe('1 Vorschlag übernommen.');
  expect(calls).toEqual([{
    method: 'POST',
    body: {
      name: 'Kim Fall', login: 'kim@example.test', gruppe: 'leitende',
      campflowPersonId: 'per_Kim', aktiv: true,
    },
  }]);
});

test('member views retain their group when searching and show known custom aliases without sensitive fields', async () => {
  const view = membersView({
    loadedAt: '',
    columns: [{ id: 'col_1', name: 'Nachweis', external_id: 'proof', type: 'text', allowed_values: null }],
    persons: [{
      id: 'per_self',
      name: { first_name: 'Kim', last_name: 'Fall' },
      group_names: ['Rover', 'Vorstand', '🟠 Wölfling'],
      join_date: '2021-08-01',
      leave_date: '2026-04-02',
      birthdate: '2013-04-02',
      gender: 'd',
      custom_proof: 'Hinterlegt',
      custom_annuity_amount: 1250,
      sepa_mandate: 'VERTRAULICH',
    }, {
      id: 'per_other',
      name: { first_name: 'Alex', last_name: 'Fall' },
      group_names: ['Vorstand'],
    }],
  }, '2026-03-29', 'per_self');
  expect(view.rows.map(({ title }) => title)).toEqual([
    'Alle Mitglieder', 'Wölflinge', 'Rover', 'Vorstand', 'Ohne Gruppe', 'Ausgetreten',
  ]);
  const group = await view.rows[1].open?.();
  const result = await group?.actions?.[0].run({ query: 'fall' });
  if (!result || typeof result === 'string') throw new Error('Suchergebnis fehlt.');
  expect(result.rows.map(({ title }) => title)).toEqual(['Kim Fall (ich)']);
  const detail = await result.rows[0].open?.();
  expect(detail?.description).toBe('Mitglied seit 01.08.2021, tritt am 02.04.2026 aus · 12 Jahre');
  expect(detail?.rows).toContainEqual({ title: 'Geschlecht', detail: 'divers' });
  expect(detail?.rows).toContainEqual({ title: 'Nachweis', detail: 'Hinterlegt' });
  expect(detail?.rows.find(({ title }) => title === 'Individueller Beitrag')?.detail).toContain('12,50');
  expect(JSON.stringify(detail?.rows)).not.toContain('VERTRAULICH');
});

test('Schnupperanfragen searches all states and only reuses the message after a matching mail failure', async () => {
  bindSession('test', null);
  const item: StaffSchnupperAnfrage = {
    id: 1, etag: '"1"', status: 'bestaetigt', stufe: 'woelflinge', alter: 8,
    kindVorname: 'Mia', name: 'Jörg Fall', email: 'familie@example.test', telefon: '',
    nachricht: '', wunschzeit: 'Freitag', antwort: 'Letzte Antwort', antwortMail: false,
    termin: { datum: '2099-01-02', zeit: '17:00', ort: 'Hof' },
    createdAt: '2026-03-19T10:00:00Z',
    bearbeitetVon: 'leitende@example.test', bearbeitetAm: '2026-03-19T11:00:00Z',
  };
  globalThis.fetch = (async () => Response.json([item])) as typeof fetch;
  const view = await people('test').schnupperanfragen();
  expect(view.rows.map(({ title }) => title)).toEqual(['Offen', 'Bestätigt', 'Abgesagt', 'Alle']);
  const result = await view.actions?.[0].run({ query: 'jorg beispiel' });
  if (!result || typeof result === 'string') throw new Error('Suchergebnis fehlt.');
  expect(result.rows).toHaveLength(0);
  const found = await view.actions?.[0].run({ query: 'jorg familie' });
  if (!found || typeof found === 'string') throw new Error('Suchergebnis fehlt.');
  const detail = await found.rows[0].open?.();
  expect(detail?.actions?.[0].fields?.find(({ key }) => key === 'antwort')?.initial).toBe('Letzte Antwort');
  expect(detail?.actions?.[1].fields?.find(({ key }) => key === 'antwort')?.initial).toBe('');
});

test('group schedules offer only free stages and save valid start and end times', async () => {
  bindSession('test', null);
  const bodies: unknown[] = [];
  globalThis.fetch = (async (_input, options) => {
    if (options?.method === 'POST') {
      bodies.push(JSON.parse(String(options.body)));
      return Response.json({ id: 'group-2' });
    }
    return Response.json({
      stufen: ['Wölflinge', 'Rover'],
      weekdays: ['Freitags'],
      items: [{
        id: 'group-1', stufe: 'Wölflinge', weekday: 'Freitag', time: '9:00 bis 10:30 Uhr',
        location: 'Hof', ageRange: '', description: '', etag: '"1"', leitende: [], exception: null,
      }],
    });
  }) as typeof fetch;
  const view = await people('test').gruppenstunden();
  const create = view.actions?.[0];
  const values = { stufe: 'Rover', weekday: 'Freitags', start: '17:00', end: '18:30', location: 'Hof' };
  expect(create?.fields?.find(({ key }) => key === 'stufe')?.choices).toEqual([
    { value: 'Rover', label: 'Rover' },
  ]);
  if (!create) throw new Error('Das Formular fehlt.');
  await expect(create.run({ ...values, end: '16:00' })).rejects.toThrow('nach dem Beginn');
  expect(bodies).toHaveLength(0);
  await create.run(values);
  expect(bodies).toEqual([{
    stufe: 'Rover', weekday: 'Freitags', time: '17:00 – 18:30 Uhr', location: 'Hof',
    ageRange: '', description: '',
  }]);
  const edit = (await view.rows[0].open?.())?.actions?.[0];
  expect(edit?.fields?.find(({ key }) => key === 'weekday')?.initial).toBe('Freitags');
  expect(edit?.fields?.find(({ key }) => key === 'start')?.initial).toBe('09:00');
});

test('a team profile exposes its public photo and removes only the displayed photo version', async () => {
  bindSession('test', null);
  const writes: { path: string; etag: string | null }[] = [];
  globalThis.fetch = (async (input, options) => {
    if (options?.method === 'DELETE') {
      writes.push({
        path: new URL(String(input)).pathname,
        etag: new Headers(options.headers).get('If-Match'),
      });
      return Response.json({ etag: '"2"', hasImage: false });
    }
    return Response.json({
      teams: ['Rover', 'Vorstand'],
      items: [{
        id: 'ldr_1', name: 'Kim Fall', teams: ['Rover'], etag: '"1"', hasImage: true,
        phone: '', street: '', postalCode: '', city: '',
      }],
    });
  }) as typeof fetch;
  const start = await people('test').leitende();
  const team = await start.rows.find(({ title }) => title === 'Rover')?.open?.();
  expect(team?.actions?.[0].fields?.find(({ key }) => key === 'team:Rover')?.initial).toBe('ja');
  const detail = await team?.rows[0].open?.();
  expect(detail?.rows[0].imageUrl).toContain('/api/leitende/ldr_1/image');
  const remove = detail?.actions?.find(({ label }) => label === 'Foto entfernen');
  expect(remove?.confirm).toContain('Kim Fall');
  expect(await remove?.run({})).toBe('Foto entfernt.');
  expect(writes).toEqual([{ path: '/api/intern/pflege/leitende/ldr_1/foto', etag: '"1"' }]);
});
