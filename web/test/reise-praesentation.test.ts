import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folienDauer, praesentationsFolien } from '../src/lib/reisePraesentation';
import type { ReiseBeitrag, ReiseTagebuch } from '../../api/lib/reisetagebuch-model';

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
    autor: '',
    autorName: 'A',
    autoren: [],
    fotos: [],
    reaktionen: [],
    kommentare: [],
    ...extra,
  };
}

const foto = (id: number) => ({
  id,
  breite: 4,
  hoehe: 3,
  aufgenommenAm: null,
  lat: null,
  lon: null,
});

test('slides: title, a slide per day, text only where there is some, one slide per photo', () => {
  const tagebuch = {
    titel: 'Schweden',
    beschreibung: 'Zwei Wochen',
    beitraege: [
      beitrag(1, '2026-07-24', { titel: 'Angekommen', fotos: [foto(1), foto(2)] }),
      // On the way: a slide also without text
      beitrag(3, '2026-07-26', { art: 'unterwegs', verkehrsmittel: 'zug' }),
      beitrag(2, '2026-07-26', { fotos: [foto(3)] }),
    ],
  } as ReiseTagebuch;
  const folien = praesentationsFolien(tagebuch);
  assert.deepEqual(
    folien.map((f) =>
      f.art === 'foto'
        ? `foto ${f.foto.id} ${f.nummer}/${f.anzahl}`
        : f.art === 'tag'
          ? `tag ${f.nummer}`
          : f.art
    ),
    [
      'titel',
      'tag 1',
      'beitrag',
      'foto 1 1/2',
      'foto 2 2/2',
      'tag 3',
      'beitrag',
      'foto 3 1/1',
      'ende',
    ]
  );
  assert.equal(folien[0].art === 'titel' && folien[0].zeitraum, '24.–26. Juli 2026');
});

test('an empty diary has a title and an end slide; long texts stay longer', () => {
  assert.deepEqual(
    praesentationsFolien({
      titel: 'Leer',
      beschreibung: '',
      beitraege: [],
    } as unknown as ReiseTagebuch).map((f) => f.art),
    ['titel', 'ende']
  );
  const lang = beitrag(1, '2026-07-24', { text: 'wort '.repeat(90) });
  assert.equal(folienDauer({ art: 'beitrag', beitrag: lang }), 20);
  assert.equal(
    folienDauer({ art: 'beitrag', beitrag: beitrag(2, '2026-07-24', { text: 'kurz' }) }),
    6
  );
});
