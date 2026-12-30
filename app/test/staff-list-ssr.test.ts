import { afterAll, beforeAll, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import type { InitialAnswers } from '../../web/src/lib/initialAnswers';

let server: ViteDevServer;

beforeAll(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    plugins: [
      svelte({ configFile: false, preprocess: vitePreprocess() }),
      {
        name: 'test-kit-state',
        resolveId(id) {
          if (id === '$app/state' || id === '$app/navigation') return `\0${id}`;
        },
        load(id) {
          if (id === '\0$app/state') {
            return 'export { render } from "svelte/server"; export const page = { url: null };';
          }
          if (id === '\0$app/navigation') {
            return 'export function goto() { throw new Error("Navigation must not run during SSR"); }';
          }
        },
      },
    ],
    resolve: {
      alias: {
        'astro:transitions/client': fileURLToPath(
          new URL('../src/lib/astroTransitions.ts', import.meta.url)
        ),
      },
      dedupe: ['svelte'],
    },
    optimizeDeps: { noDiscovery: true },
    ssr: { optimizeDeps: { noDiscovery: true } },
    server: { middlewareMode: true, ws: false, watch: null },
  });
});

afterAll(async () => {
  await server?.close();
});

async function listHtml(path: string, search: string, answers: InitialAnswers): Promise<string> {
  const { page, render } = await server.ssrLoadModule('$app/state');
  page.url = new URL(path + search, 'https://example.org');
  const { default: List } = await server.ssrLoadModule(`/src/routes${path}/+page.svelte`);
  const { renderWith } = await server.ssrLoadModule('/src/lib/server/initialAnswers.ts');
  return renderWith({ answers, late: [] }, () => render(List).body);
}

test('the first render lists only archived campaigns for an archive link', async () => {
  const path = '/leitendenbereich/sammelbestellungen';
  const campaign = { startsAt: '2025-01-01', endsAt: '2025-02-01', catalog: [] };
  const answers = {
    '/api/intern/pflege/sammelbestellungen': {
      outdated: false,
      data: [
        { ...campaign, id: '1', title: 'Aktuelle Testbestellung', archived: false },
        { ...campaign, id: '2', title: 'Archivierte Testbestellung', archived: true },
      ],
    },
  };
  const archived = await listHtml(path, '?archiv=1', answers);
  expect(archived).toContain('Archivierte Testbestellung');
  expect(archived).not.toContain('Aktuelle Testbestellung');
  const current = await listHtml(path, '', answers);
  expect(current).toContain('Aktuelle Testbestellung');
  expect(current).not.toContain('Archivierte Testbestellung');
}, 30_000);

test('the first render lists only former members for a former-members link', async () => {
  const path = '/leitendenbereich/mitglieder';
  const person = { join_date: '2020-01-01', group_names: [] };
  const answers = {
    '/api/intern/mitglieder': {
      outdated: false,
      data: {
        loadedAt: '2025-01-01',
        persons: [
          { ...person, id: '1', name: { first_name: 'Aktives Testmitglied' } },
          {
            ...person,
            id: '2',
            name: { first_name: 'Ehemaliges Testmitglied' },
            leave_date: '2021-01-01',
          },
        ],
      },
    },
  };
  const former = await listHtml(path, '?gruppe=ausgetreten', answers);
  expect(former).toContain('Ehemaliges Testmitglied');
  expect(former).not.toContain('Aktives Testmitglied');
  const current = await listHtml(path, '', answers);
  expect(current).toContain('Aktives Testmitglied');
  expect(current).not.toContain('Ehemaliges Testmitglied');
}, 30_000);

const task = { description: '', assignees: [], assignee: '', dueDate: null };
const taskProject = { id: 1, title: 'Testprojekt', campflowId: 'evt_test' };

const taskAnswers = (tasks: unknown[]): InitialAnswers => ({
  '/api/intern/pflege/aufgaben': {
    outdated: false,
    data: { tasks, projects: [taskProject], templates: [] },
  },
});

const leader = { hasImage: false, phone: '', street: '', city: '', postalCode: '' };
const hour = { weekday: 'Freitag', time: '17:00' };
const event = { start_date: '2025-01-01', end_date: '2025-01-02' };

interface FilterCase {
  route: string;
  search: string;
  included: string;
  excluded: string;
  answers: InitialAnswers;
}
const filterCases: FilterCase[] = [
  {
    route: 'aufgaben',
    search: '?aktion=evt_test',
    included: 'Aufgabe aus der Aktion',
    excluded: 'Aufgabe ohne Aktion',
    answers: taskAnswers([
      { ...task, id: 1, state: 'offen', projectId: 1, title: 'Aufgabe aus der Aktion' },
      { ...task, id: 2, state: 'offen', projectId: null, title: 'Aufgabe ohne Aktion' },
    ]),
  },
  {
    route: 'aufgaben/vorschlaege',
    search: '?protokoll=1',
    included: 'Vorschlag aus dem Protokoll',
    excluded: 'Vorschlag aus anderem Protokoll',
    answers: taskAnswers([
      { ...task, id: 1, state: 'vorschlag', sourceId: '1', title: 'Vorschlag aus dem Protokoll' },
      {
        ...task,
        id: 2,
        state: 'vorschlag',
        sourceId: '2',
        title: 'Vorschlag aus anderem Protokoll',
      },
    ]),
  },
  {
    route: 'leitende',
    search: '?team=Rover',
    included: 'Leitung im Roverteam',
    excluded: 'Leitung im Vorstand',
    answers: {
      '/api/intern/pflege/leitende': {
        outdated: false,
        data: {
          teams: ['Rover', 'Vorstand'],
          items: [
            { ...leader, id: '1', name: 'Leitung im Roverteam', teams: ['Rover'] },
            { ...leader, id: '2', name: 'Leitung im Vorstand', teams: ['Vorstand'] },
          ],
        },
      },
    },
  },
  {
    route: 'gruppenstunden-hinweise',
    search: '?stufe=Rover',
    included: 'Rover-Testtreff',
    excluded: 'Wölflings-Testtreff',
    answers: {
      '/api/intern/pflege/gruppenstunden': {
        outdated: false,
        data: {
          stufen: ['Rover', 'Wölflinge'],
          weekdays: ['Freitag'],
          items: [
            {
              ...hour,
              id: '1',
              stufe: 'Rover',
              exception: {
                startDate: '2025-01-03',
                endDate: '2025-01-03',
                message: 'Rover-Testtreff',
              },
            },
            {
              ...hour,
              id: '2',
              stufe: 'Wölflinge',
              exception: {
                startDate: '2025-01-03',
                endDate: '2025-01-03',
                message: 'Wölflings-Testtreff',
              },
            },
          ],
        },
      },
    },
  },
];

test.each(filterCases)(
  'SSR filters $route by the requested selection',
  async (entry) => {
    const path = `/leitendenbereich/${entry.route}`;
    const filtered = await listHtml(path, entry.search, entry.answers);
    expect(filtered).toContain(entry.included);
    expect(filtered).not.toContain(entry.excluded);
    const all = await listHtml(path, '', entry.answers);
    expect(all).toContain(entry.included);
    expect(all).toContain(entry.excluded);
  },
  30_000
);

test('SSR opens the requested Aktionen category instead of the default', async () => {
  const answers: InitialAnswers = {
    '/api/intern/aktionen': {
      outdated: false,
      data: [
        { ...event, id: 'evt_1', title: 'Sichtbare Testaktion' },
        { ...event, id: 'evt_2', title: 'Sonstige Testbestellung', keineAktion: true },
      ],
    },
  };
  const path = '/leitendenbereich/aktionen';
  const other = await listHtml(path, '?jahr=2025&art=sonstiges', answers);
  expect(other).toContain('Sonstige Testbestellung');
  expect(other).not.toContain('Sichtbare Testaktion');
  const normal = await listHtml(path, '?jahr=2025', answers);
  expect(normal).toContain('Sichtbare Testaktion');
  expect(normal).not.toContain('Sonstige Testbestellung');
  const month = await listHtml(path, '?ansicht=monat&monat=2025-01', answers);
  expect(month).toContain('Januar 2025');
  expect(month).toContain('Sichtbare Testaktion');
}, 30_000);

test('SSR selects the requested Abrechnung archive instead of current entries', async () => {
  const answers: InitialAnswers = {
    '/api/intern/aktionen': {
      outdated: false,
      data: [
        { ...event, id: 'evt_1', title: 'Aktuelle Testabrechnung', archived: false },
        { ...event, id: 'evt_2', title: 'Archivierte Testabrechnung', archived: true },
      ],
    },
  };
  const path = '/leitendenbereich/abrechnung';
  const archived = await listHtml(path, '?archiv=1', answers);
  expect(archived).toContain('Archivierte Testabrechnung');
  expect(archived).not.toContain('Aktuelle Testabrechnung');
  const current = await listHtml(path, '', answers);
  expect(current).toContain('Aktuelle Testabrechnung');
  expect(current).not.toContain('Archivierte Testabrechnung');
}, 30_000);

test('SSR opens the requested Beiträge list instead of the overview', async () => {
  const answers: InitialAnswers = {
    '/api/intern/beitraege': {
      outdated: false,
      data: { fees: [], batches: [], loadedAt: '2025-01-01' },
    },
  };
  const path = '/leitendenbereich/beitraege';
  const list = await listHtml(path, '?ansicht=alle', answers);
  expect(list).toMatch(/<h2 id="beitraege-liste"[^>]+>Alle Beiträge<\/h2>/);
  expect(await listHtml(path, '', answers)).toContain('id="beitraege-sammlungen"');
}, 30_000);

test('SSR uses gallery cards for the requested Belege view and rows by default', async () => {
  const answers: InitialAnswers = {
    '/api/intern/pflege/belege': {
      outdated: false,
      data: [
        {
          id: '1',
          shop: 'Sichtbarer Testbeleg',
          date: '2025-01-01',
          amountCent: 100,
          status: 'Eingereicht',
          paidBy: '',
          aktion: '',
          kostenstelle: '',
          kategorie: '',
          submittedBy: '',
          art: 'Ausgabe',
        },
      ],
    },
  };
  const path = '/leitendenbereich/belege';
  const gallery = await listHtml(path, '?ansicht=galerie', answers);
  expect(gallery).toContain('Sichtbarer Testbeleg');
  expect(gallery).toMatch(/<ul class="grid [^"]+" aria-label="Belege">/);
  const list = await listHtml(path, '', answers);
  expect(list).toContain('Sichtbarer Testbeleg');
  expect(list).toMatch(/<ul class="divide-y [^"]+" aria-label="Belege">/);
}, 30_000);

test('SSR hides all tasks for an Aktion without a linked project', async () => {
  const path = '/leitendenbereich/aufgaben';
  const answers = taskAnswers([
    { ...task, id: 1, state: 'offen', projectId: 1, title: 'Aufgabe aus fremdem Projekt' },
    { ...task, id: 2, state: 'offen', projectId: null, title: 'Aufgabe ohne Projekt' },
  ]);
  const scoped = await listHtml(path, '?aktion=evt_ohne_projekt', answers);
  expect(scoped).toContain('Für diese Aktion ist noch kein Aufgabenprojekt verknüpft.');
  expect(scoped).not.toContain('Aufgabe aus fremdem Projekt');
  expect(scoped).not.toContain('Aufgabe ohne Projekt');
  const all = await listHtml(path, '', answers);
  expect(all).toContain('Aufgabe aus fremdem Projekt');
  expect(all).toContain('Aufgabe ohne Projekt');
}, 30_000);

test('the calendar alone does not settle the CampFlow-only view in SSR', async () => {
  const path = '/leitendenbereich/aktionen';
  const search = '?jahr=2025&art=sonstiges';
  const calendar: InitialAnswers = {
    '/api/intern/pflege/aktionen': {
      outdated: false,
      data: {
        items: [
          {
            id: '1',
            title: 'Bisher geladener Kalendereintrag',
            start: '2025-01-03',
            end: '2025-01-03',
            stufen: [],
          },
        ],
      },
    },
  };
  const nothingFound = 'Keine Bestellungen oder sonstigen Einträge für diese Auswahl.';
  const pending = await listHtml(path, search, calendar);
  expect(pending).toContain('Bestellungen und sonstige Einträge werden aus CampFlow geladen');
  expect(pending).not.toContain(nothingFound);
  const normal = await listHtml(path, '?jahr=2025', calendar);
  expect(normal).toContain('Bisher geladener Kalendereintrag');
  const empty = await listHtml(path, search, {
    ...calendar,
    '/api/intern/aktionen': { outdated: false, data: [] },
  });
  expect(empty).toContain(nothingFound);
  expect(empty).not.toContain('Bestellungen und sonstige Einträge werden aus CampFlow geladen');
}, 30_000);
