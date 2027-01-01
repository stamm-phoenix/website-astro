import { expect, test } from 'bun:test';
import { favoriteChoices, normalizeFavorites, quickLinks } from './favorites';
import catalog from './generated/favorites.json';

const staff = ['team_leitende'];
const paths = (names: string[]) => names.map((name) => '/leitendenbereich/' + name);
const tabs = (names: string[]) => quickLinks(paths(names), staff).map(({ url }) => url);

test('the three middle tabs use the same fallback and favorite order as StaffNav', () => {
  expect(tabs([])).toEqual(paths(['aufgaben', 'belege', 'aktionen']));
  expect(tabs(['protokolle', 'aufgaben', 'aufgaben'])).toEqual(paths(['aufgaben', 'protokolle', 'belege']));
  expect(tabs(['aktionen', 'belege', 'sammelbestellungen', 'aufgaben'])).toEqual(
    paths(['aufgaben', 'sammelbestellungen', 'belege']));
  expect(tabs(['nami-abgleich', 'nikolaus-fahrt', 'unbekannt'])).toEqual(catalog.defaults);
  expect(quickLinks([], [])).toEqual([]);
});

test('the picker restricts selection to favorite paths available to the account', () => {
  const choices = favoriteChoices([...staff, 'nikolaus-active']).map((link) => link.url);
  expect(choices).not.toContain('/leitendenbereich/nikolaus-fahrt');
  expect(choices).not.toContain('/leitendenbereich/nami-abgleich');
  expect(choices).toContain('/leitendenbereich/nikolaus-steuerung');
  expect(normalizeFavorites([catalog.legacyMailboxes[0], catalog.mailbox])).toEqual([catalog.mailbox]);
  for (const path of catalog.paths) expect(catalog.labels.some(([url]) => url === path)).toBe(true);
});
