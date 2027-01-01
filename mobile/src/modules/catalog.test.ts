import { expect, test } from 'bun:test';
import { overviewUrl, searchModules } from './catalog';

test('returns the canonical overview and registered leader module links', () => {
  expect(overviewUrl).toBe('https://www.stamm-phoenix.de/leitendenbereich');

  const modules = searchModules('');
  expect(modules.length).toBeGreaterThan(10);
  expect(modules.every((module) => module.title.length > 0 && module.description.length > 0)).toBe(true);
  expect(
    modules.every((module) =>
      /^https:\/\/www\.stamm-phoenix\.de\/leitendenbereich(?:\/[a-z0-9-]+)*$/i.test(module.url)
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
  expect(all).not.toContain('https://www.stamm-phoenix.de/leitendenbereich/nami-abgleich');
  expect(all).not.toContain('https://www.stamm-phoenix.de/leitendenbereich/essensplanung-steuerung');
  expect(all).not.toContain('https://www.stamm-phoenix.de/leitendenbereich/essensplanung-zutaten');
});

test('ships no mailboxes, team rules or season-dependent links', () => {
  const links = searchModules('').map((link) => link.url);
  expect(new Set(links).size).toBe(links.length);
  expect(links).not.toContain(overviewUrl + '/email');
  expect(links).not.toContain(overviewUrl + '/nikolaus-fahrt');
  expect(searchModules('@stamm-phoenix.de')).toEqual([]);
});
