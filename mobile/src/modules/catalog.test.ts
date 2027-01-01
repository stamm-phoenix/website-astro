import { expect, test } from 'bun:test';
import { overviewPath, searchModules, workspaceURL } from './catalog';

test('returns the canonical overview and registered leader module links', () => {
  expect(overviewPath).toBe('/leitendenbereich');

  const modules = searchModules('');
  expect(workspaceURL()).toBe('phoenix-leitende://app/leitendenbereich');
  for (const { url } of modules) expect(workspaceURL(url)).toBe('phoenix-leitende://app' + url);
  expect(modules.length).toBeGreaterThan(10);
  expect(modules.every((module) => module.title.length > 0 && module.description.length > 0)).toBe(true);
  expect(
    modules.every((module) =>
      /^\/leitendenbereich(?:\/[a-z0-9-]+)*$/i.test(module.url)
    )
  ).toBe(true);
});

test('searches titles, descriptions and registered keywords with German normalization', () => {
  expect(searchModules('rusthaus').map((module) => module.title)).toContain('Sammelbestellungen');
  expect(searchModules('fahrgemeinschaft').map((module) => module.title)).toContain('Fahrten');
  expect(searchModules('kassenbeleg').map((module) => module.title)).toContain('Belege');
  expect(searchModules('nikolaus saison').map((module) => module.title)).toContain('Nikolaus-Steuerung');
});

test('requires every query term and returns no results for unmatched terms', () => {
  expect(searchModules('nikolaus nonexistent')).toEqual([]);
  expect(searchModules('not-a-module')).toEqual([]);
});

test('omits modules restricted to selected leader roles', () => {
  const all = searchModules('').map((module) => module.url);
  expect(all).not.toContain('/leitendenbereich/nami-abgleich');
  expect(all).not.toContain('/leitendenbereich/essensplanung-steuerung');
  expect(all).not.toContain('/leitendenbereich/essensplanung-zutaten');
});

test('ships no mailboxes, team rules or season-dependent links', () => {
  const links = searchModules('').map((link) => link.url);
  expect(new Set(links).size).toBe(links.length);
  expect(links).not.toContain(overviewPath + '/email');
  expect(links).not.toContain(overviewPath + '/nikolaus-fahrt');
  expect(searchModules('@stamm-phoenix.de')).toEqual([]);
});

test('never hands URLs, credentials or arbitrary routes to the operating system', () => {
  for (const target of [
    'https://www.stamm-phoenix.de/leitendenbereich',
    '//example.org', '/logout', '/leitendenbereich/../logout',
    '/leitendenbereich/aufgaben?code=private', '/leitendenbereich/aufgaben#private',
    '/leitendenbereich/%2f', '/leitendenbereich/unbekannt',
  ]) {
    expect(() => workspaceURL(target)).toThrow('Unbekannter Bereich');
  }
});
