import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEERER_BEITRAG,
  beitragName,
  entwurfStrecke,
  fuegeWegpunktEin,
  letzterAmTag,
  mitEntwurf,
  reihenfolgeOptionen,
  teiltStrecke,
  vorgaengerAmTag,
} from '../src/lib/reiseUnterwegs';
import type { ReiseBeitrag } from '../../api/lib/reisetagebuch-model';

function beitrag(id: number, datum: string, extra: Partial<ReiseBeitrag> = {}): ReiseBeitrag {
  return { ...LEERER_BEITRAG, id, datum, reihenfolge: id, ...extra };
}

const hamburg = beitrag(1, '2026-07-24', { titel: 'Hamburg', lat: 53.55, lon: 9.99 });
const kaffee = beitrag(2, '2026-07-24', { ort: 'Café am Hafen' });
const uppsala = beitrag(3, '2026-07-25', { ort: 'Uppsala', lat: 59.86, lon: 17.64 });
const beitraege = [hamburg, kaffee, uppsala];

test('posts are named by title, place or how the travellers went', () => {
  assert.equal(beitragName(hamburg), 'Hamburg');
  assert.equal(beitragName(kaffee), 'Café am Hafen');
  assert.equal(
    beitragName(beitrag(9, '2026-07-24', { art: 'unterwegs', verkehrsmittel: 'schiff' })),
    'Mit dem Schiff'
  );
  assert.equal(beitragName(beitrag(9, '2026-07-24')), 'Beitrag vom Fr., 24. Juli 2026');
});

test('a post goes after one of its day, or first; a new one comes last', () => {
  assert.equal(vorgaengerAmTag(beitraege, 2), 1);
  assert.equal(vorgaengerAmTag(beitraege, 3), null);
  assert.equal(letzterAmTag(beitraege, '2026-07-24'), 2);
  assert.equal(letzterAmTag(beitraege, '2026-07-24', 2), 1);
  assert.equal(letzterAmTag(beitraege, '2026-07-30'), null);
  assert.deepEqual(reihenfolgeOptionen(beitraege, '2026-07-24', 1), [
    { nach: null, text: 'Als Erstes am Tag' },
    { nach: 2, text: 'Nach „Café am Hafen“' },
  ]);
});

test('the post being written is put at its place to draw its line', () => {
  const faehre = beitrag(-1, '2026-07-24', { art: 'unterwegs', verkehrsmittel: 'schiff' });
  assert.deepEqual(
    mitEntwurf(beitraege, faehre, 1).map((b) => b.id),
    [1, -1, 2, 3]
  );
  assert.deepEqual(
    mitEntwurf(beitraege, { ...faehre, datum: '2026-07-25' }, null).map((b) => b.id),
    [1, 2, -1, 3]
  );
  // A post of another day: last of its own day
  assert.deepEqual(
    mitEntwurf(beitraege, faehre, 3).map((b) => b.id),
    [1, 2, -1, 3]
  );
  const strecke = entwurfStrecke(beitraege, { ...faehre, wegpunkte: [[57, 11]] }, 2);
  assert.deepEqual(strecke && [strecke.von, strecke.nach, strecke.wegpunkte], [
    { lat: 53.55, lon: 9.99 },
    { lat: 59.86, lon: 17.64 },
    [[57, 11]],
  ]);
  // Before the first place there is nothing to start from
  assert.equal(entwurfStrecke(beitraege, faehre, null), null);
  assert.deepEqual(
    fuegeWegpunktEin(
      [
        [1, 1],
        [3, 3],
      ],
      1,
      [2, 2]
    ),
    [
      [1, 1],
      [2, 2],
      [3, 3],
    ]
  );
});

test('two posts on the way between the same places share their line', () => {
  const bus = beitrag(5, '2026-07-24', { art: 'unterwegs', verkehrsmittel: 'bus' });
  const faehre = beitrag(-1, '2026-07-24', { art: 'unterwegs', verkehrsmittel: 'schiff' });
  const mitBus = [hamburg, bus, kaffee, uppsala];
  assert.equal(teiltStrecke(mitBus, faehre, 2), true);
  // A place between them: each has its own line
  assert.equal(teiltStrecke(mitBus, faehre, null), false);
  assert.equal(teiltStrecke(beitraege, faehre, 2), false);
});
