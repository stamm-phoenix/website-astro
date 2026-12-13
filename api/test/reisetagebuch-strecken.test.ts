import test from 'node:test';
import assert from 'node:assert/strict';
import {
  entfernungKm,
  grosskreis,
  reiseStrecken,
  type ReiseKartenBeitrag,
  type ReiseWegpunkt,
} from '../lib/reisetagebuch-karte';
import {
  setzeLaengenFort,
  verkleinereVerlauf,
  zuRoutendeStrecken,
} from '../lib/reisetagebuch-strecken';

function ort(
  id: number,
  lat: number | null,
  lon: number | null,
  fotos: ReiseKartenBeitrag['fotos'] = []
): ReiseKartenBeitrag {
  return { id, art: 'ort', lat, lon, verkehrsmittel: null, wegpunkte: [], fotos };
}

function unterwegs(
  id: number,
  verkehrsmittel: NonNullable<ReiseKartenBeitrag['verkehrsmittel']>,
  wegpunkte: ReiseWegpunkt[] = [],
  fotos: ReiseKartenBeitrag['fotos'] = []
): ReiseKartenBeitrag {
  return { id, art: 'unterwegs', lat: null, lon: null, verkehrsmittel, wegpunkte, fotos };
}

test('a post on the way leads from the place before it to the place after it', () => {
  const strecken = reiseStrecken([
    // Nothing before it: no line
    unterwegs(1, 'bus'),
    ort(2, 50, 8),
    // A post without a place is skipped on both sides
    ort(3, null, null),
    unterwegs(4, 'zug', [[51, 8.5]], [{ lat: 40, lon: 0 }]),
    // The place of the first photo with a position counts
    ort(5, null, null, [
      { lat: null, lon: null },
      { lat: 52, lon: 10 },
    ]),
    // Same place on both sides: no line
    unterwegs(6, 'zu_fuss'),
    ort(7, 52, 10),
    unterwegs(8, 'flugzeug'),
    ort(9, 6.9, 79.9),
    // Nothing after it: no line
    unterwegs(10, 'schiff'),
  ]);
  assert.deepEqual(
    strecken.map((s) => [s.beitragId, s.verkehrsmittel, s.von, s.nach, s.wegpunkte]),
    [
      [4, 'zug', { lat: 50, lon: 8 }, { lat: 52, lon: 10 }, [[51, 8.5]]],
      [8, 'flugzeug', { lat: 52, lon: 10 }, { lat: 6.9, lon: 79.9 }, []],
    ]
  );
});

test('only legs by road or path within a sensible distance are routed', () => {
  const offen = zuRoutendeStrecken([
    ort(1, 50, 8),
    unterwegs(2, 'auto'),
    ort(3, 50.1, 8.1),
    unterwegs(4, 'fahrrad'),
    ort(5, 50.2, 8.2),
    unterwegs(6, 'zug'),
    ort(7, 50.3, 8.3),
    // Frankfurt to Colombo by bus: too far to route, drawn straight
    unterwegs(8, 'bus'),
    ort(9, 6.9, 79.9),
    unterwegs(10, 'zu_fuss'),
    ort(11, 7, 80),
    // Pulled far away: the detour counts, too long to walk
    unterwegs(12, 'zu_fuss', [[9, 80]]),
    ort(13, 7.01, 80),
  ]);
  assert.deepEqual(
    offen.map((s) => [s.beitragId, s.modus]),
    [
      [2, 'driving'],
      [4, 'walking'],
      [10, 'walking'],
    ]
  );
});

test('a flight is drawn as a great circle that does not jump across the date line', () => {
  const frankfurt = { lat: 50.03, lon: 8.57 };
  const colombo = { lat: 7.18, lon: 79.88 };
  assert.ok(Math.abs(entfernungKm(frankfurt, colombo) - 8060) < 50);
  const bogen = grosskreis(frankfurt, colombo, 32);
  assert.equal(bogen.length, 33);
  assert.deepEqual(
    bogen[0].map((v) => Math.round(v * 100) / 100),
    [50.03, 8.57]
  );
  assert.deepEqual(
    bogen[32].map((v) => Math.round(v * 100) / 100),
    [7.18, 79.88]
  );
  // The arc bends north of the straight line on the map
  assert.ok(bogen[16][0] > (frankfurt.lat + colombo.lat) / 2);

  const ueberDatumsgrenze = grosskreis({ lat: 35.55, lon: 139.78 }, { lat: 37.62, lon: -122.38 });
  for (let i = 1; i < ueberDatumsgrenze.length; i++) {
    assert.ok(Math.abs(ueberDatumsgrenze[i][1] - ueberDatumsgrenze[i - 1][1]) < 20);
  }
});

test('a routed course is thinned for the map', () => {
  const gerade = Array.from({ length: 1000 }, (_, i) => [50 + i / 1000, 8] as [number, number]);
  assert.deepEqual(verkleinereVerlauf(gerade), [
    [50, 8],
    [50.999, 8],
  ]);
  const zickzack = Array.from(
    { length: 5000 },
    (_, i) => [50 + i / 1000, 8 + (i % 2) * 0.01] as [number, number]
  );
  assert.ok(verkleinereVerlauf(zickzack).length <= 400);
});

test('a routed course continues from its start past the date line', () => {
  // Pulled to 190° on the map; Azure Maps answers in -180 to 180
  assert.deepEqual(
    setzeLaengenFort(
      [
        [60, 178],
        [61, -179],
        [62, -170],
      ],
      178
    ),
    [
      [60, 178],
      [61, 181],
      [62, 190],
    ]
  );
  // A start on a copy of the world moves the whole course with it
  assert.deepEqual(setzeLaengenFort([[50, 8]], 368), [[50, 368]]);
});
