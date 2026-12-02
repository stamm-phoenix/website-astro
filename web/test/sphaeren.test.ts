import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gesamt, imJahrGesehen } from '../src/lib/kostenstellen';
import { sphaeren } from '../src/lib/sphaeren';
import { sphaerenPdf } from '../src/lib/sphaerenPdf';
import type {
  KategorieStatistik,
  KostenstelleStatistik,
  KostenstellenSphaere,
} from '../../api/lib/kostenstellen-model';

const kategorie = (
  name: string,
  sphere: KostenstellenSphaere | null,
  incomeCent: number,
  expensesCent: number,
  fields: Partial<KategorieStatistik> = {}
): KategorieStatistik => ({
  id: name ? `cat_${name}` : null,
  name,
  sphere,
  incomeCent,
  expensesCent,
  balanceCent: incomeCent + expensesCent,
  openIncomeCent: 0,
  openExpensesCent: 0,
  bookings: 1,
  yearTotals: [],
  ...fields,
});

const kostenstelle = (
  name: string,
  categories: KategorieStatistik[],
  fields: Partial<KostenstelleStatistik> = {}
): KostenstelleStatistik => ({
  id: `cun_${name}`,
  name,
  color: null,
  archived: false,
  ...gesamt(categories),
  years: [],
  yearTotals: [],
  categories,
  ...fields,
});

const lager = kostenstelle('Stammeslager', [
  kategorie('Verpflegung', 'purpose', 0, -8000),
  kategorie('Teilnahmebeiträge', 'purpose', 15000, 0),
  kategorie('Getränkeverkauf', 'business', 3000, -1000),
]);
const allgemein = kostenstelle('Allgemein', [
  kategorie('Mitgliedsbeiträge', 'ideal', 20000, 0),
  kategorie('Zinsen', 'assets', 50, 0),
  kategorie('', null, 0, -300),
]);

test('splits the Kostenstellen by the Sphäre of their Kategorien', () => {
  const result = sphaeren([lager, allgemein], 'name');
  assert.deepEqual(
    result.map((s) => [s.name, s.incomeCent, s.expensesCent, s.kostenstellen.length]),
    [
      ['Ideeller Bereich', 20000, 0, 1],
      ['Zweckbetrieb', 15000, -8000, 1],
      ['Vermögensverwaltung', 50, 0, 1],
      ['Wirtschaftlicher Geschäftsbetrieb', 3000, -1000, 1],
      ['Ohne Sphäre', 0, -300, 1],
    ]
  );
  assert.deepEqual(result[1]!.kostenstellen[0]!.kategorien, ['Teilnahmebeiträge', 'Verpflegung']);
  assert.deepEqual(result[4]!.kostenstellen[0]!.kategorien, ['Ohne Kategorie']);
  // Nothing is lost or counted twice
  assert.deepEqual(gesamt(result), gesamt([lager, allgemein]));
});

test('lists the four Sphären also without bookings, „Ohne Sphäre“ only when needed', () => {
  const result = sphaeren([lager], 'name');
  assert.deepEqual(
    result.map((s) => [s.sphere, s.kostenstellen.length]),
    [
      ['ideal', 0],
      ['purpose', 1],
      ['assets', 0],
      ['business', 1],
    ]
  );
});

test('sorts the Kostenstellen of a Sphäre as chosen', () => {
  const zelt = kostenstelle('Zeltlager', [kategorie('Essen', 'purpose', 0, -20000)]);
  const names = (sortierung: 'name' | 'ausgaben') =>
    sphaeren([zelt, lager], sortierung)[1]!.kostenstellen.map((k) => k.name);
  assert.deepEqual(names('name'), ['Stammeslager', 'Zeltlager']);
  assert.deepEqual(names('ausgaben'), ['Zeltlager', 'Stammeslager']);
});

test('leaves out Kategorien without bookings in the chosen year', () => {
  const mitJahren = kostenstelle(
    'Lager',
    [
      kategorie('Verpflegung', 'purpose', 0, -8000, {
        yearTotals: [
          {
            year: 2025,
            incomeCent: 0,
            expensesCent: -8000,
            balanceCent: -8000,
            openIncomeCent: 0,
            openExpensesCent: 0,
            bookings: 1,
          },
        ],
      }),
      kategorie('Getränke', 'business', 3000, 0),
    ],
    { years: [2025, 2026] }
  );
  const result = sphaeren([imJahrGesehen(mitJahren, 2025)], 'name');
  assert.equal(result.find((s) => s.sphere === 'business')!.kostenstellen.length, 0);
  assert.equal(result.find((s) => s.sphere === 'purpose')!.expensesCent, -8000);
});

test('the PDF has an overview and one section per Sphäre', () => {
  const report = sphaerenPdf({
    sphaeren: sphaeren([lager, allgemein], 'name'),
    ansicht: 'aktuell',
    jahr: 2026,
    sortierung: 'name',
    loadedAt: '2026-12-02T10:00:00Z',
  });
  assert.equal(report.title, 'Sphären 2026');
  assert.match(report.fileName, /Sphären 2026\.pdf$/);
  assert.deepEqual(
    report.sections.map((s) => s.heading),
    [
      'Übersicht',
      'Ideeller Bereich',
      'Zweckbetrieb',
      'Vermögensverwaltung',
      'Wirtschaftlicher Geschäftsbetrieb',
      'Ohne Sphäre',
    ]
  );
  assert.deepEqual(report.sections[2]!.rows![0]!.slice(0, 2), [
    'Stammeslager',
    'Teilnahmebeiträge, Verpflegung',
  ]);
});
