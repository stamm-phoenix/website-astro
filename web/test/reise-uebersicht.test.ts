import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autorenNamen,
  autorenText,
  beitragAutorenText,
  dauerText,
  geteiltText,
  laender,
  namenText,
} from '../src/lib/reiseUebersicht';
import { linienMitte, streckenLinie } from '../src/lib/reiseKarteZeichnen';
import type { ReiseBeitrag, ReiseTagebuch } from '../../api/lib/reisetagebuch-model';

function person(id: number, name: string, rolle: 'besitzer' | 'autor' | 'besucher', login = '') {
  return { id, name, rolle, login };
}

const tagebuch = {
  login: 'ich@example.test',
  personen: [
    person(1, 'Ich', 'besitzer', 'ich@example.test'),
    person(2, 'Anna', 'autor', 'anna@example.test'),
    person(3, 'Ben', 'autor', 'ben@example.test'),
    person(4, 'Carla', 'autor', 'carla@example.test'),
    person(5, 'Dora', 'besucher', 'dora@example.test'),
  ],
  gaeste: [
    { id: 1, name: 'Oma', status: 'freigegeben' as const },
    { id: 2, name: 'Opa', status: 'angefragt' as const },
  ],
  beitraege: [{ land: 'DE' }, { land: null }, { land: 'TR' }, { land: 'LK' }, { land: 'DE' }],
} as unknown as ReiseTagebuch;

describe('Überblick', () => {
  test('the length counts the first and the last day', () => {
    assert.equal(dauerText('2026-11-11', '2026-11-30'), '20 Tage · 11.–30. November 2026');
    assert.equal(dauerText('2026-11-11', '2026-11-11'), '1 Tag · 11. November 2026');
    assert.equal(dauerText(null, null), '');
  });

  test('countries are named in German in the order of the trip', () => {
    assert.deepEqual(laender(tagebuch), ['Deutschland', 'Türkei', 'Sri Lanka']);
  });

  test('writers and readers are named, the person asking as „dir“', () => {
    assert.equal(namenText(['A', 'B', 'C']), 'A, B und C');
    assert.equal(namenText(['A', 'B', 'C', 'D', 'E']), 'A, B und 3 weiteren');
    assert.equal(autorenText(tagebuch), 'Von dir, Anna und 2 weiteren');
    // Requests of guests are not shared with yet
    assert.equal(geteiltText(tagebuch), 'Geteilt mit Dora und Oma');
    assert.equal(geteiltText({ ...tagebuch, personen: [], gaeste: [] }), 'Mit niemandem geteilt');
  });
});

describe('Karte', () => {
  const strecke = (
    verkehrsmittel: ReiseBeitrag['verkehrsmittel'] & string,
    wegpunkte: [number, number][] = []
  ) => ({
    beitragId: 7,
    verkehrsmittel,
    von: { lat: 50, lon: 8 },
    nach: { lat: 51, lon: 9 },
    wegpunkte,
  });

  test('a leg goes through the points it was pulled to', () => {
    assert.deepEqual(streckenLinie(strecke('schiff', [[52, 7]]), []), [
      [50, 8],
      [52, 7],
      [51, 9],
    ]);
    // A flight: one arc per part, joined without the doubled point
    const flug = streckenLinie(strecke('flugzeug', [[52, 7]]), []);
    assert.equal(flug.length, 64 * 2 + 1);
    assert.deepEqual(flug[64].map(Math.round), [52, 7]);
  });

  test('a leg follows its routed course only while its places are unchanged', () => {
    const verlauf = {
      beitragId: 7,
      von: { lat: 50, lon: 8 },
      nach: { lat: 51, lon: 9 },
      wegpunkte: [] as [number, number][],
    };
    const punkte: [number, number][] = [
      [50, 8],
      [50.5, 8.7],
      [51, 9],
    ];
    assert.deepEqual(streckenLinie(strecke('bus'), [{ ...verlauf, punkte }]), punkte);
    const verschoben = { ...verlauf, nach: { lat: 52, lon: 9 }, punkte };
    // Pulled elsewhere since: straight through the new point until it is routed again
    assert.equal(streckenLinie(strecke('bus', [[50.2, 8.9]]), [{ ...verlauf, punkte }]).length, 3);
    assert.deepEqual(streckenLinie(strecke('bus'), [verschoben]), [
      [50, 8],
      [51, 9],
    ]);
    assert.equal(streckenLinie(strecke('zug'), []).length, 2);
    assert.ok(streckenLinie(strecke('flugzeug'), []).length > 2);
  });

  test('the symbol of a leg sits halfway along it, also on a straight leg', () => {
    // Nürnberg to Hamburg by train: only the two ends
    const [lat, lon] = linienMitte([
      [49.45, 11.08],
      [53.55, 9.99],
    ]);
    // Halfway on the map, where the line crosses this longitude (a bit north of 51.5° in Mercator)
    assert.ok(Math.abs(lon - 10.535) < 0.01 && lat > 51.5 && lat < 51.7);
    // A long leg: the symbol lies on the line as Leaflet draws it in Web Mercator
    const [mLat, mLon] = linienMitte([
      [40, 0],
      [60, 30],
    ]);
    assert.equal(mLon, 15);
    assert.ok(Math.abs(mLat - 51.2) < 0.2);
    // A routed course: the middle by length, not the middle point of the list
    const mitte = linienMitte([
      [0, 0],
      [0, 0.1],
      [0, 0.2],
      [0, 4],
    ]);
    assert.ok(Math.abs(mitte[0]) < 1e-9 && Math.abs(mitte[1] - 2) < 1e-9);
  });
});

describe('Autor:innen eines Beitrags', () => {
  test('everyone who wrote or changed a post is named, the person asking as „dir“', () => {
    const autoren = [
      { login: 'anna@example.test', name: 'Anna' },
      { login: 'ich@example.test', name: 'Ich' },
    ];
    assert.equal(
      beitragAutorenText({ autoren, autorName: 'Anna' }, 'ich@example.test'),
      'Von dir und Anna'
    );
    assert.equal(beitragAutorenText({ autoren, autorName: 'Anna' }, 'gast:1'), 'Von Anna und Ich');
    // Guests get no logins; nobody is „dir“ then
    const ohneLogin = autoren.map((a) => ({ ...a, login: '' }));
    assert.equal(
      beitragAutorenText({ autoren: ohneLogin, autorName: 'Anna' }, ''),
      'Von Anna und Ich'
    );
    assert.equal(autorenNamen({ autoren, autorName: 'Anna' }), 'Anna, Ich');
  });
});
