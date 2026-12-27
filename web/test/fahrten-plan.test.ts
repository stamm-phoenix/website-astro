import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  KEINE_ANPASSUNGEN,
  planFahrt,
  withDriver,
  withMove,
  withRemoved,
} from '../src/lib/fahrtenPlan';
import type { FahrtPerson } from '../src/lib/fahrtenPlan';
import { fahrtenRows } from '../src/lib/fahrtenCsv';

const LEITENDE = 'Leitende / Ehemalige / Externe';

function person(id: string, gruppe: string, plaetze = 0, nachname = id): FahrtPerson {
  return { id, name: id, nachname, gruppe, plaetze: { hin: plaetze, rueck: plaetze } };
}

/** Driver id of the car each passenger sits in. */
function seating(personen: FahrtPerson[]): Record<string, string> {
  const plan = planFahrt(personen, 'hin');
  return Object.fromEntries(
    plan.autos.flatMap((auto) => auto.mitfahrende.map((p) => [p.id, auto.fahrer.id]))
  );
}

test('Leitende ride with Leitende first, then with the oldest children', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 5),
    person('rover-fahrer', '🔴 Rover', 4),
    person('leitung-fahrer', LEITENDE, 3),
    person('leitung-1', LEITENDE),
    person('leitung-2', LEITENDE),
    person('leitung-3', LEITENDE),
    person('rover', '🔴 Rover'),
    person('woe-1', '🟠 Wölfling'),
    person('woe-2', '🟠 Wölfling'),
    person('woe-3', '🟠 Wölfling'),
  ];

  const seats = seating(personen);
  const leitende = ['leitung-1', 'leitung-2', 'leitung-3'].map((id) => seats[id]);
  // The Leitende car is full of Leitende; the one left over rides with the Rover, not the Wölflinge
  assert.equal(leitende.filter((fahrer) => fahrer === 'leitung-fahrer').length, 2);
  assert.ok(leitende.includes('rover-fahrer'));
  assert.ok(!leitende.includes('woe-fahrer'));
});

test('without a Leitende car, Leitende ride with the oldest Stufe that has seats', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 6),
    person('pfadi-fahrer', '🟢 Pfadfinder*in', 3),
    person('leitung', LEITENDE),
    person('woe-1', '🟠 Wölfling'),
    person('woe-2', '🟠 Wölfling'),
    person('woe-3', '🟠 Wölfling'),
    person('woe-4', '🟠 Wölfling'),
  ];

  assert.equal(seating(personen).leitung, 'pfadi-fahrer');
});

test('siblings from different Stufen share a car when there is room', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 3),
    person('rover-fahrer', '🔴 Rover', 2),
    person('huber-woe', '🟠 Wölfling', 0, 'Huber'),
    person('huber-rover', '🔴 Rover', 0, 'Huber'),
    person('maier-woe', '🟠 Wölfling', 0, 'Maier'),
  ];

  const seats = seating(personen);
  assert.notEqual(seats['huber-woe'], undefined);
  assert.equal(seats['huber-rover'], seats['huber-woe']);
});

test('a child rides with the sibling whose family drives, even when another car is filled first', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 5),
    person('erik', '🔵 Jungpfadfinder*in', 4, 'Radisch'),
    person('leah', '🟠 Wölfling', 0, 'Radisch'),
    person('woe-1', '🟠 Wölfling'),
    person('woe-2', '🟠 Wölfling'),
    person('jupfi-1', '🔵 Jungpfadfinder*in'),
    person('jupfi-2', '🔵 Jungpfadfinder*in'),
    person('pfadi', '🟢 Pfadfinder*in'),
  ];

  assert.equal(seating(personen).leah, 'erik');
});

test('a sibling who is the only passenger of the family car stays there', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 5),
    person('erik', '🔵 Jungpfadfinder*in', 3, 'Radisch'),
    person('leah', '🟠 Wölfling', 0, 'Radisch'),
    person('woe-1', '🟠 Wölfling'),
    person('woe-2', '🟠 Wölfling'),
    person('woe-3', '🟠 Wölfling'),
  ];

  assert.equal(seating(personen).leah, 'erik');
});

test('someone moved to no seat by hand is not picked as driver later', () => {
  const personen = [
    person('gross', '🟠 Wölfling', 5),
    person('mittel', '🟠 Wölfling', 4),
    person('klein', '🟠 Wölfling', 3),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
    person('kind-3', '🟠 Wölfling'),
  ];
  const anpassungen = {
    ...KEINE_ANPASSUNGEN,
    keinFahrer: ['gross'],
    verschoben: [['klein', null]] satisfies [string, string | null][],
  };

  const plan = planFahrt(personen, 'hin', anpassungen);
  assert.ok(!plan.autos.map((auto) => auto.fahrer.id).includes('klein'));
  assert.ok(plan.ohnePlatz.map((p) => p.id).includes('klein'));
});

test('the CSV export lists everyone in the plan, including those taken out', () => {
  const personen = [
    person('fahrer', '🟠 Wölfling', 3),
    person('kind', '🟠 Wölfling'),
    person('daheim', '🟠 Wölfling'),
  ];
  const plan = planFahrt(personen, 'hin', { ...KEINE_ANPASSUNGEN, entfernt: ['daheim'] });

  const rows = fahrtenRows([plan]).slice(1);
  assert.deepEqual(rows.map((row) => row[2]).sort(), ['daheim', 'fahrer', 'kind']);
  assert.equal(rows.find((row) => row[2] === 'daheim')?.[1], 'Nicht eingeplant');
});

test('someone taken out and planned back in returns to the seat chosen by hand', () => {
  const personen = [
    person('gross', '🟠 Wölfling', 4),
    person('klein', '🟠 Wölfling', 3),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
    person('kind-3', '🟠 Wölfling'),
  ];
  const moved = withMove(KEINE_ANPASSUNGEN, 'kind-1', null);
  const back = withRemoved(withRemoved(moved, 'kind-1', true), 'kind-1', false);

  assert.deepEqual(
    planFahrt(personen, 'hin', back).ohnePlatz.map((p) => p.id),
    ['kind-1']
  );
});

test("a driver's sibling keeps the family seat even when a Leitende passenger wants it", () => {
  const personen = [
    person('leitung-fahrer', LEITENDE, 2, 'Huber'),
    person('woe-fahrer', '🟠 Wölfling', 4),
    person('leitung', LEITENDE),
    person('huber-kind', '🟠 Wölfling', 0, 'Huber'),
    person('kind', '🟠 Wölfling'),
  ];

  const seats = seating(personen);
  assert.equal(seats['huber-kind'], 'leitung-fahrer');
  assert.equal(seats.leitung, 'woe-fahrer');
});

test('a Leitende sibling also rides in the family car first', () => {
  const personen = [
    person('leitung-fahrer', LEITENDE, 4),
    person('huber-fahrer', '🟠 Wölfling', 2, 'Huber'),
    person('huber-leitung', LEITENDE, 0, 'Huber'),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
  ];

  assert.equal(seating(personen)['huber-leitung'], 'huber-fahrer');
});

test('every Leitende who offered seats drives, even with only their own seat', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 6),
    person('leitung-allein', LEITENDE, 1),
    person('leitung-mit-platz', LEITENDE, 3),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
  ];

  const plan = planFahrt(personen, 'hin');
  assert.deepEqual(
    plan.autos.map((auto) => auto.fahrer.id).sort(),
    ['leitung-allein', 'leitung-mit-platz', 'woe-fahrer'].sort()
  );
});

test('a Leitende set to "Fährt nicht" rides along instead', () => {
  const personen = [
    person('woe-fahrer', '🟠 Wölfling', 6),
    person('leitung-allein', LEITENDE, 1),
    person('kind-1', '🟠 Wölfling'),
  ];

  const plan = planFahrt(personen, 'hin', { ...KEINE_ANPASSUNGEN, keinFahrer: ['leitung-allein'] });
  assert.deepEqual(
    plan.autos.map((auto) => auto.fahrer.id),
    ['woe-fahrer']
  );
});

test('a car someone was moved into by hand stays in the plan when another driver is added', () => {
  const personen = [
    person('gross', '🟠 Wölfling', 5),
    person('mittel', '🟠 Wölfling', 3),
    person('extra', '🟠 Wölfling', 3),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
    person('kind-3', '🟠 Wölfling'),
    person('kind-4', '🟠 Wölfling'),
  ];
  const anpassungen = withDriver(withMove(KEINE_ANPASSUNGEN, 'kind-1', 'mittel'), 'extra', true);

  const plan = planFahrt(personen, 'hin', anpassungen);
  const mittel = plan.autos.find((auto) => auto.fahrer.id === 'mittel');
  assert.ok(mittel?.mitfahrende.map((p) => p.id).includes('kind-1'));
});

test('someone moved to no seat by hand needs no seat, so no extra car drives for them', () => {
  const personen = [
    person('fahrer-a', '🟠 Wölfling', 4),
    person('fahrer-b', '🟠 Wölfling', 4),
    person('kind-1', '🟠 Wölfling'),
    person('kind-2', '🟠 Wölfling'),
    person('kind-3', '🟠 Wölfling'),
  ];

  const plan = planFahrt(personen, 'hin', withMove(KEINE_ANPASSUNGEN, 'kind-1', null));
  assert.equal(plan.autos.length, 1);
  assert.deepEqual(
    plan.ohnePlatz.map((p) => p.id),
    ['kind-1']
  );
});

test('the sibling bonus expires after one sibling is seated in another car', () => {
  const firstDriver = person('a', 'Wölflinge', 2);
  const secondDriver = person('b', 'Wölflinge', 2);
  const firstInOrder = person('same-id', 'Wölflinge', 0, '');
  const firstSibling = person('same-id', 'Wölflinge', 0, 'MÜLLER');
  const secondSibling = person('second-sibling', 'Wölflinge', 0, 'Müller');

  const plan = planFahrt(
    [firstDriver, secondDriver, firstInOrder, firstSibling, secondSibling],
    'hin'
  );

  assert.deepEqual(
    plan.autos.map((auto) => auto.mitfahrende.length),
    [1, 1]
  );
  assert.equal(plan.autos[0].mitfahrende[0], firstSibling);
  assert.equal(plan.autos[1].mitfahrende[0], firstInOrder);
  assert.equal(plan.ohnePlatz[0], secondSibling);
});

test('manual seats determine the first tier in a tie and candidate ties follow input order', () => {
  const driver = person('a', LEITENDE, 4);
  const rover = person('rover', 'Rover');
  const woelfling = person('wölfling', 'Wölflinge');
  const roverFirst = person('z', 'Rover');
  const roverSecond = person('b', 'Rover');
  const woelflingFirst = person('c', 'Wölflinge');
  const anpassungen = withMove(
    withMove(KEINE_ANPASSUNGEN, rover.id, driver.id),
    woelfling.id,
    driver.id
  );

  const plan = planFahrt(
    [driver, woelflingFirst, roverFirst, roverSecond, rover, woelfling],
    'hin',
    anpassungen
  );

  assert.deepEqual(plan.autos[0].mitfahrende, [rover, woelfling, roverFirst]);
  assert.deepEqual(plan.ohnePlatz, [woelflingFirst, roverSecond]);
});
