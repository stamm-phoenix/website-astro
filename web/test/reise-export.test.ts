import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorMessage } from '../src/lib/api';
import {
  beitraegeCsv,
  canvaCsv,
  csvZeile,
  dateiTeil,
  exportDateiname,
  exportNamen,
  rohdaten,
} from '../src/lib/reiseExport';
import { exportiereReisetagebuch } from '../src/lib/reiseExportZip';
import type {
  ReiseBeitrag,
  ReiseExportDatei,
  ReiseTagebuch,
} from '../../api/lib/reisetagebuch-model';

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

const tagebuch: ReiseTagebuch = {
  id: 1,
  etag: '"1"',
  titel: 'Sommerlager: Schweden/Norwegen',
  beschreibung: '',
  rolle: 'besitzer',
  login: 'anna@example.test',
  personen: [],
  gaeste: [],
  beitraege: [
    beitrag(1, '2026-07-24', { titel: 'Angekommen in Karlstad!', fotos: [foto(10), foto(11)] }),
    beitrag(2, '2026-07-26', {
      ort: 'Klarälven',
      text: 'Kanus, "nass" und Regen; schön',
      fotos: [{ ...foto(12), video: { dauerMs: 2000 } }],
    }),
  ],
};

const dateien: ReiseExportDatei[] = [
  { fotoId: 10, beitragId: 1, typ: 'jpg', bytes: 10, originalName: 'IMG_1.JPG' },
  { fotoId: 11, beitragId: 1, typ: 'png', bytes: 10, originalName: '' },
  { fotoId: 12, beitragId: 2, typ: 'mp4', bytes: 10, originalName: '' },
];

test('files are named in the order of the timeline with day and title', () => {
  assert.equal(dateiTeil('  Angekommen in Karlstad!  '), 'Angekommen-in-Karlstad');
  assert.deepEqual(
    [...exportNamen(tagebuch, dateien).values()],
    [
      '001_2026-07-24_Angekommen-in-Karlstad.jpg',
      '002_2026-07-24_Angekommen-in-Karlstad.png',
      '003_2026-07-26_Klarälven.mp4',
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
    '2026-07-26;3;;"Kanus, ""nass"" und Regen; schön";Klarälven;;;;Anna;003_2026-07-26_Klarälven.mp4'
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

const abweichungen = [
  { name: 'reordered photos', dateien: [dateien[1], dateien[0], dateien[2]], mitVideos: true },
  { name: 'reordered posts', dateien: [dateien[2], dateien[0], dateien[1]], mitVideos: false },
  { name: 'added photo', dateien: [...dateien, { ...dateien[0], fotoId: 13 }], mitVideos: true },
  { name: 'removed photo', dateien: dateien.slice(1), mitVideos: true },
  {
    name: 'photo moved to a different visible post',
    dateien: [{ ...dateien[0], beitragId: 2 }, ...dateien.slice(1)],
    mitVideos: true,
  },
  { name: 'duplicate photo', dateien: [dateien[0], dateien[0], dateien[2]], mitVideos: true },
  { name: 'removed video in a ZIP without videos', dateien: dateien.slice(0, 2), mitVideos: false },
];

for (const abweichung of abweichungen) {
  test(`the export stops before downloading on mismatch: ${abweichung.name}`, async (t) => {
    const fetch = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(null, { status: 404 })
    );
    await assert.rejects(
      exportiereReisetagebuch(
        tagebuch,
        { dateien: abweichung.dateien, bytes: 30, bytesOhneVideos: 20 },
        abweichung.mitVideos,
        () => {}
      ),
      (error: unknown) => {
        assert.equal(fetch.mock.callCount(), 0);
        assert.match(errorMessage(error, 'Exportfehler'), /Lade die Seite neu/);
        return true;
      }
    );
  });
}

test('a matching plan downloads the photos when videos are left out', async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    return new Response('Foto');
  });
  let dateiname = '';
  const link = { href: '', download: '', click: () => (dateiname = link.download) };
  const documentBefore = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => link },
  });
  try {
    await exportiereReisetagebuch(
      tagebuch,
      { dateien, bytes: 30, bytesOhneVideos: 20 },
      false,
      () => {}
    );
    assert.deepEqual(urls, [
      '/api/intern/reisetagebuch/1/fotos/10?groesse=original',
      '/api/intern/reisetagebuch/1/fotos/11?groesse=original',
    ]);
    assert.equal(dateiname, 'Reisetagebuch Sommerlager Schweden Norwegen.zip');
  } finally {
    if (documentBefore) Object.defineProperty(globalThis, 'document', documentBefore);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
