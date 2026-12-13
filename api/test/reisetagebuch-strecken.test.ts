import test from 'node:test';
import assert from 'node:assert/strict';
import {
  entfernungKm,
  grosskreis,
  reiseStrecken,
  type ReiseKartenBeitrag,
} from '../lib/reisetagebuch-karte';
import { verkleinereVerlauf, zuRoutendeStrecken } from '../lib/reisetagebuch-strecken';

function beitrag(
  id: number,
  lat: number | null,
  lon: number | null,
  verkehrsmittel: ReiseKartenBeitrag['verkehrsmittel'] = null,
  fotos: ReiseKartenBeitrag['fotos'] = []
): ReiseKartenBeitrag {
  return { id, lat, lon, verkehrsmittel, fotos };
}

test('a leg leads from the last post with a place to the next post with a means of travel', () => {
  const strecken = reiseStrecken([
    beitrag(1, 50, 8),
    // Without a means of travel: a pin, but no line to it
    beitrag(2, 51, 9),
    // Without a place: skipped, the next leg starts at post 2
    beitrag(3, null, null, 'bus'),
    // The place of the first photo with a position counts
    beitrag(4, null, null, 'zug', [
      { lat: null, lon: null },
      { lat: 52, lon: 10 },
    ]),
    // Same place as before: no line
    beitrag(5, 52, 10, 'zu_fuss'),
    beitrag(6, 6.9, 79.9, 'flugzeug'),
  ]);
  assert.deepEqual(
    strecken.map((s) => [s.beitragId, s.verkehrsmittel, s.von, s.nach]),
    [
      [4, 'zug', { lat: 51, lon: 9 }, { lat: 52, lon: 10 }],
      [6, 'flugzeug', { lat: 52, lon: 10 }, { lat: 6.9, lon: 79.9 }],
    ]
  );
});

test('only legs by road or path within a sensible distance are routed', () => {
  const offen = zuRoutendeStrecken([
    beitrag(1, 50, 8),
    beitrag(2, 50.1, 8.1, 'auto'),
    beitrag(3, 50.2, 8.2, 'fahrrad'),
    beitrag(4, 50.3, 8.3, 'zug'),
    // Frankfurt to Colombo by bus: too far to route, drawn straight
    beitrag(5, 6.9, 79.9, 'bus'),
    beitrag(6, 7, 80, 'zu_fuss'),
  ]);
  assert.deepEqual(
    offen.map((s) => [s.beitragId, s.modus]),
    [
      [2, 'driving'],
      [3, 'walking'],
      [6, 'walking'],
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
