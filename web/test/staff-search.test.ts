import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffModuleOf, staffPage } from '../src/lib/staffModules';
import { STAFF_MODULE_SECTIONS, staffIntro } from '../src/lib/staffSections';
import { NIKOLAUS_CONTROL_MODULE } from '../src/lib/staffModulesNikolaus';
import { STAFF_MODULES } from '../src/lib/staffModuleList';
import { searchStaffModules, yourStaffModules } from '../src/lib/staffSearch';

const titles = (query: string): string[] =>
  searchStaffModules(query, STAFF_MODULE_SECTIONS).flatMap((group) =>
    group.modules.map((module) => module.title)
  );

test('an empty search keeps every group', () => {
  assert.equal(searchStaffModules('  ', STAFF_MODULE_SECTIONS), STAFF_MODULE_SECTIONS);
});

test('the search finds modules by title, other words and without umlauts', () => {
  assert.deepEqual(titles('beleg'), ['Belege', 'Eigenbeleg']);
  assert.ok(titles('kassenzettel').includes('Belege'));
  assert.deepEqual(titles('kasse').slice(0, 3).sort(), ['Abrechnung', 'Belege', 'Eigenbeleg']);
  assert.ok(titles('rusthaus').includes('Sammelbestellungen'));
  assert.deepEqual(titles('gibt es nicht'), []);
});

test('German umlaut spellings find the same modules with the same ranking', () => {
  assert.equal(titles('Ruesthaus')[0], 'Sammelbestellungen');
  assert.equal(titles('BEITRAEGE')[0], 'Beiträge');
  assert.equal(titles('Kueche')[0], 'Meine Planungen');
  assert.deepEqual(titles('Ruesthaus'), titles('Ru\u0308sthaus'));
  assert.deepEqual(titles('Beitraege'), titles('Beitrage'));
  assert.deepEqual(titles('Kueche'), titles('Küche'));
});

test('each search word can match a different field and use a different spelling', () => {
  assert.equal(titles('Kasse Beitraege')[0], 'Beiträge');
  assert.deepEqual(titles('Kueche öffnen'), ['Meine Planungen']);
  assert.deepEqual(titles('Kueche loeschen'), ['Steuerung']);
  assert.deepEqual(titles('Beitraege schreiben'), ['Blog']);
});

test('literal ue in a module title stays searchable without creating a new spelling', () => {
  assert.equal(titles('Steuerung')[0], 'Steuerung');
  assert.deepEqual(titles('Steurung'), []);
});

test('the best match comes first, also across the groups', () => {
  assert.equal(titles('fo')[0], 'Fotos');
  assert.equal(titles('blog')[0], 'Blog');
  assert.equal(titles('nikolaus').length, 0);
});

test('your areas are the favorites first, then the recent ones, without repeats', () => {
  const modules = [...STAFF_MODULES, NIKOLAUS_CONTROL_MODULE];
  const picked = yourStaffModules(
    ['/leitendenbereich/belege'],
    ['/leitendenbereich/fotos', '/leitendenbereich/belege', '/weg', '/leitendenbereich/blog'],
    modules,
    2
  );
  assert.deepEqual(
    picked.map((module) => module.title),
    ['Belege', 'Fotos']
  );
});

test('a detail page belongs to the module above it', () => {
  assert.equal(staffModuleOf(staffPage('/leitendenbereich/blog/beitrag'))?.title, 'Blog');
  assert.equal(staffModuleOf(staffPage('/leitendenbereich/aktionen/fahrten'))?.title, 'Fahrten');
  assert.equal(staffModuleOf(staffPage('/leitendenbereich')), null);
  assert.equal(staffModuleOf(staffPage('/leitendenbereich/wieder-angemeldet')), null);
});

test('no room left means no recent areas, even with eight favorites', () => {
  const modules = [...STAFF_MODULES, NIKOLAUS_CONTROL_MODULE];
  const favorites = modules.slice(0, 8).map((module) => module.href);
  assert.deepEqual(yourStaffModules([], ['/leitendenbereich/blog'], modules, 0), []);
  assert.equal(yourStaffModules(favorites, ['/leitendenbereich/blog'], modules, 8).length, 8);
});

test('page help adds context while the kitchen keeps its existing descriptions', () => {
  assert.equal(staffIntro(staffPage('/leitendenbereich/aufgaben')), undefined);
  assert.match(staffIntro(staffPage('/leitendenbereich/eigenbeleg')) ?? '', /Unterschreibe/);
  const kitchen = STAFF_MODULE_SECTIONS.find((section) => section.id === 'essensplanung')!;
  assert.equal(kitchen.modules.length, 3);
  for (const page of kitchen.modules) {
    assert.equal(staffIntro(page), page.intro ?? page.description);
  }
});
