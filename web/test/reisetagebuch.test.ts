import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exifAngaben,
  gesehenText,
  gruppiereNachTag,
  kartenPunkte,
  umfangText,
  tagAbweichung,
  vorschlagDatum,
  vorschlagPosition,
  vorschlagTag,
  zeitraumText,
} from '../src/lib/reisetagebuch';
import type { ReiseBeitrag, ReiseFoto } from '../../api/lib/reisetagebuch-model';

function foto(id: number, lat: number | null = null, lon: number | null = null): ReiseFoto {
  return { id, breite: 10, hoehe: 10, aufgenommenAm: null, lat, lon };
}

function beitrag(id: number, datum: string, extra: Partial<ReiseBeitrag> = {}): ReiseBeitrag {
  return {
    id,
    etag: '"1"',
    art: 'ort',
    datum,
    reihenfolge: id,
    titel: '',
    text: '',
    ort: '',
    lat: null,
    lon: null,
    land: null,
    kategorie: null,
    verkehrsmittel: null,
    wegpunkte: [],
    autor: 'a@example.test',
    autorName: 'A',
    autoren: [],
    fotos: [],
    reaktionen: [],
    kommentare: [],
    ...extra,
  };
}

describe('Zeitstrahl', () => {
  test('days are counted from the first post, gaps included', () => {
    const tage = gruppiereNachTag([
      beitrag(1, '2026-07-24'),
      beitrag(2, '2026-07-24'),
      beitrag(3, '2026-07-26'),
      beitrag(4, '2026-08-01'),
    ]);
    assert.deepEqual(
      tage.map((t) => [t.datum, t.nummer, t.beitraege.length]),
      [
        ['2026-07-24', 1, 2],
        ['2026-07-26', 3, 1],
        ['2026-08-01', 9, 1],
      ]
    );
  });

  test('a period reads naturally in German', () => {
    assert.equal(zeitraumText('2026-07-24', '2026-07-24'), '24. Juli 2026');
    assert.equal(zeitraumText('2026-07-24', '2026-07-31'), '24.–31. Juli 2026');
    assert.equal(zeitraumText('2026-07-24', '2026-08-02'), '24. Juli – 2. Aug. 2026');
    assert.equal(zeitraumText('2026-12-30', '2027-01-02'), '30.12.2026 – 02.01.2027');
    assert.equal(zeitraumText(null, null), '');
  });

  test('counts and seen lists', () => {
    assert.equal(umfangText(1, 0), '1 Beitrag');
    assert.equal(umfangText(3, 1), '3 Beiträge · 1 Foto');
    assert.equal(gesehenText([]), 'Noch von niemandem gesehen');
    assert.equal(gesehenText(['Anna', 'Ben']), 'Gesehen von Anna und Ben');
    assert.equal(
      gesehenText(['Anna', 'Ben', 'Carla', 'Dora', 'Emil']),
      'Gesehen von Anna, Ben und 3 weiteren'
    );
  });
});

describe('Karte', () => {
  test('a post is placed by its place, else by its first photo with a position', () => {
    const punkte = kartenPunkte([
      beitrag(1, '2026-07-24', { lat: 59, lon: 18, titel: 'Stockholm' }),
      beitrag(2, '2026-07-25', { fotos: [foto(1), foto(2, 60, 17)], ort: 'Uppsala' }),
      beitrag(3, '2026-07-26', { fotos: [foto(3)] }),
    ]);
    assert.deepEqual(
      punkte.map((p) => [p.beitragId, p.lat, p.lon, p.titel]),
      [
        [1, 59, 18, 'Stockholm'],
        [2, 60, 17, 'Uppsala'],
      ]
    );
  });
});

describe('Fotos', () => {
  test('camera time and position become the values of the upload', () => {
    const angaben = exifAngaben({
      DateTimeOriginal: new Date(2026, 6, 24, 18, 5, 9),
      latitude: 59.3,
      longitude: 18.1,
    });
    assert.deepEqual(angaben, { aufgenommenAm: '2026-07-24T18:05:09', lat: 59.3, lon: 18.1 });
    assert.deepEqual(exifAngaben(undefined), { aufgenommenAm: null, lat: null, lon: null });
    assert.equal(exifAngaben({ latitude: 0, longitude: 0 }).lat, null);
  });

  test('day and place of a new post come from the photos, the day else is today', () => {
    const angaben = [
      { aufgenommenAm: null, lat: null, lon: null },
      { aufgenommenAm: '2026-07-25T09:00:00', lat: 60, lon: 17 },
      { aufgenommenAm: '2026-07-24T21:00:00', lat: 59, lon: 18 },
    ];
    assert.equal(vorschlagDatum(angaben, '2026-12-12'), '2026-07-24');
    assert.equal(vorschlagDatum([], '2026-12-12'), '2026-12-12');
    assert.deepEqual(vorschlagPosition(angaben), { lat: 60, lon: 17 });
    assert.equal(vorschlagPosition([angaben[0]]), null);
  });

  test('a new post starts inside the trip, today only while it runs', () => {
    const reise = [beitrag(1, '2026-07-24'), beitrag(2, '2026-08-02')];
    assert.equal(vorschlagTag([], '2026-12-14'), '2026-12-14');
    assert.equal(vorschlagTag(reise, '2026-12-14'), '2026-08-02');
    assert.equal(vorschlagTag(reise, '2026-08-03'), '2026-08-03');
    assert.equal(vorschlagTag(reise, '2026-07-30'), '2026-07-30');
    assert.equal(vorschlagTag(reise, '2026-07-01'), '2026-08-02');
  });

  test('warns about a day far outside the trip, not about the trip itself', () => {
    const reise = [beitrag(1, '2026-07-24'), beitrag(2, '2026-08-02')];
    assert.equal(tagAbweichung(reise, '2026-08-02'), null);
    assert.equal(tagAbweichung(reise, '2026-08-09'), null);
    assert.equal(tagAbweichung([], '2026-12-14'), null);
    assert.match(tagAbweichung(reise, '2026-12-14') ?? '', /24\.07\.2026 bis 02\.08\.2026/);
    assert.match(tagAbweichung(reise, '2026-06-01') ?? '', /weit/);
    // The post being changed does not count as part of the trip
    assert.equal(tagAbweichung([beitrag(1, '2026-07-24')], '2026-12-14', 1), null);
  });
});
