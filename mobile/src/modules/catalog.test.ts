import { expect, test } from 'bun:test';
import { searchModules } from './catalog';
import groups from './generated/links.json';

const staff = ['team_leitende'];
const paths = (roles: string[]) => searchModules('', roles).map(({ url }) => url);

test('filters by staff membership, additional team roles and season before search', () => {
  expect(paths(['team_admin'])).toEqual([]);
  expect(paths(staff)).not.toContain('/leitendenbereich/nami-abgleich');
  expect(paths([...staff, 'team_admin'])).toContain('/leitendenbereich/nami-abgleich');
  expect(paths(staff)).not.toContain('/leitendenbereich/nikolaus-fahrt');
  expect(paths([...staff, 'nikolaus-active'])).toContain('/leitendenbereich/nikolaus-fahrt');
  expect(searchModules('nami-abgleich', staff)).toEqual([]);
  expect(JSON.stringify(groups)).not.toContain('@');
});

test('search uses the web keywords and requires every term', () => {
  for (const [query, title] of [['rusthaus', 'Sammelbestellungen'], ['fahrgemeinschaft', 'Fahrten'],
    ['kassenbeleg', 'Belege'], ['nikolaus saison', 'Nikolaus-Steuerung']]) {
    expect(searchModules(query, staff).map((module) => module.title)).toContain(title);
  }
  expect(searchModules('nikolaus nonexistent', staff)).toEqual([]);
});
