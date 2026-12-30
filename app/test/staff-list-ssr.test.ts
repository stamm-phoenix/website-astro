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
  return renderWith(answers, () => render(List).body);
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
