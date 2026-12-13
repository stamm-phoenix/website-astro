import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  beitraegeCsv,
  canvaCsv,
  csvZeile,
  dateiTeil,
  exportDateiname,
  exportNamen,
  rohdaten,
} from '../src/lib/reiseExport';
import type { ReiseBeitrag, ReiseTagebuch } from '../../api/lib/reisetagebuch-model';

const foto = (id: number) => ({
  id,
  breite: 4,
  hoehe: 3,
  aufgenommenAm: null,
  lat: null,
  lon: null,
});

function beitrag(id: number, datum: string, extra: Partial<ReiseBeitrag>): ReiseBeitrag {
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
    autor: 'anna@example.test',
    autorName: 'Anna',
    autoren: [{ login: 'anna@example.test', name: 'Anna' }],
    fotos: [],
    reaktionen: [],
    kommentare: [],
    ...extra,
  };
}

const tagebuch = {
  id: 1,
  titel: 'Sommerlager: Schweden/Norwegen',
  beschreibung: '',
  beitraege: [
    beitrag(1, '2026-07-24', { titel: 'Angekommen in Karlstad!', fotos: [foto(10), foto(11)] }),
    beitrag(2, '2026-07-26', {
      ort: 'Klarälven',
      text: 'Kanus, "nass" und Regen; schön',
      fotos: [foto(12)],
    }),
  ],
} as unknown as ReiseTagebuch;

const dateien = [
  { fotoId: 10, beitragId: 1, typ: 'jpg' as const, bytes: 10, originalName: 'IMG_1.JPG' },
  { fotoId: 11, beitragId: 1, typ: 'png' as const, bytes: 10, originalName: '' },
  { fotoId: 12, beitragId: 2, typ: 'jpg' as const, bytes: 10, originalName: '' },
];

test('files are named in the order of the timeline with day and title', () => {
  assert.equal(dateiTeil('  Angekommen in Karlstad!  '), 'Angekommen-in-Karlstad');
  assert.deepEqual(
    [...exportNamen(tagebuch, dateien).values()],
    [
      '001_2026-07-24_Angekommen-in-Karlstad.jpg',
      '002_2026-07-24_Angekommen-in-Karlstad.png',
      '003_2026-07-26_Klarälven.jpg',
    ]
  );
  assert.equal(exportDateiname(tagebuch.titel), 'Reisetagebuch Sommerlager Schweden Norwegen.zip');
});

test('the tables quote what needs it; Canva gets one line per file', () => {
  assert.equal(csvZeile(['a', 'b;c', 'd"e', null, 3], ';'), 'a;"b;c";"d""e";;3');
  assert.equal(csvZeile(['=1+1', '@a', '-x', -3.5], ','), "'=1+1,'@a,'-x,-3.5");
  const namen = exportNamen(tagebuch, dateien);
  const beitraege = beitraegeCsv(tagebuch, namen)
    .replace(String.fromCharCode(0xfeff), '')
    .split('\r\n');
  assert.equal(beitraege[0], 'Datum;Tag;Titel;Text;Ort;Unterwegs mit;Breite;Länge;Von;Dateien');
  assert.equal(
    beitraege[2],
    '2026-07-26;3;;"Kanus, ""nass"" und Regen; schön";Klarälven;;;;Anna;003_2026-07-26_Klarälven.jpg'
  );
  const canva = canvaCsv(tagebuch, namen).replace(String.fromCharCode(0xfeff), '').split('\r\n');
  assert.equal(canva.length, 5);
  assert.equal(
    canva[1],
    '001_2026-07-24_Angekommen-in-Karlstad.jpg,2026-07-24,Tag 1,Angekommen in Karlstad!,,'
  );
  // Files left out of the archive (e.g. videos) are left out of the table too
  assert.equal(canvaCsv(tagebuch, new Map([[10, 'a.jpg']])).split('\r\n').length, 3);
});

test('the raw data carry the posts and their files, without logins', () => {
  const daten = JSON.parse(rohdaten(tagebuch, exportNamen(tagebuch, dateien)));
  assert.equal(daten.beitraege[1].tag, 3);
  assert.equal(daten.beitraege[0].dateien[1].datei, '002_2026-07-24_Angekommen-in-Karlstad.png');
  assert.ok(!JSON.stringify(daten).includes('anna@example.test'));
});
