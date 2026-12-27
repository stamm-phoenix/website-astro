import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fahrtPersonen, planFahrt } from '../src/lib/fahrtenPlan';
import { autosGeplant, autosText } from '../src/lib/fahrtenStatus';
import type { CampflowEventDetail } from '../src/lib/types/aktionen';

function detail(seats: [hin: unknown, rueck: unknown][]): CampflowEventDetail {
  return {
    columns: [
      { id: 'c1', name: 'Plätze Hinfahrt' },
      { id: 'c2', name: 'Plätze Rückfahrt' },
    ],
    persons: seats.map(([hin, rueck], i) => ({
      id: `p${i}`,
      name: { first_name: `Person${i}`, last_name: 'Test' },
      c1: hin,
      c2: rueck,
    })),
  } as unknown as CampflowEventDetail;
}

test('not loaded yet shows nothing', () => {
  assert.equal(autosText(null), null);
});

test('no offered seats means no cars', () => {
  assert.equal(
    autosText(
      detail([
        [0, 0],
        ['', ''],
      ])
    ),
    'Noch keine Autos'
  );
});

test('equal numbers of cars in both directions are named once', () => {
  assert.equal(autosText(detail([[4, 4]])), 'Vorschlag: 1 Auto');
  assert.equal(
    autosText(
      detail([
        [2, 2],
        [2, 2],
        [0, 0],
      ])
    ),
    'Vorschlag: 2 Autos'
  );
});

test('columns that are not found are named instead of zero cars', () => {
  const unknown = { columns: [], persons: [] } as unknown as CampflowEventDetail;
  assert.equal(autosText(unknown), 'Plätze nicht erkannt');
});

test('different numbers name both directions', () => {
  assert.equal(autosText(detail([[4, 0]])), 'Vorschlag: hin 1 Auto, zurück 0 Autos');
});

test('cancelled drivers and passengers do not affect the suggested number of cars', () => {
  const event = detail([
    [6, 6],
    [3, 1],
    [2, 2],
    [0, 0],
    [0, 0],
  ]);
  event.persons[0].group_names = ['Leitende'];
  event.persons[0].cancellation_date = '2026-12-01';
  event.persons[4].cancellation_date = '2026-12-02';

  assert.deepEqual(autosGeplant(event), { hin: 1, rueck: 2 });
  assert.equal(autosText(event), 'Vorschlag: hin 1 Auto, zurück 2 Autos');
});

test('car counts match the full automatic plan across mixed registrations', () => {
  let seed = 41;
  const randomInt = (limit: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  };
  const groups = ['Leitende', 'Rover', 'Wölflinge', ''];

  for (let sample = 0; sample < 100; sample++) {
    const event = detail(
      Array.from({ length: randomInt(40) }, () => [
        Math.max(0, randomInt(10) - 5),
        Math.max(0, randomInt(16) - 6),
      ])
    );
    for (const person of event.persons) {
      person.group_names = [groups[randomInt(groups.length)]];
      if (randomInt(5) === 0) person.cancellation_date = '2026-12-01';
    }

    const personen = fahrtPersonen(event.persons, event.columns, { hin: 'c1', rueck: 'c2' });
    assert.deepEqual(
      autosGeplant(event),
      {
        hin: planFahrt(personen, 'hin').autos.length,
        rueck: planFahrt(personen, 'rueck').autos.length,
      },
      `sample ${sample}`
    );
  }
});
