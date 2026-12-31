import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadCategories, filterDownloads } from '../src/lib/downloadsFilter';

const FILES = [
  { fileName: 'Packliste Sommerlager.pdf', category: 'Lager' },
  { fileName: 'Mitgliedsantrag DPSG.pdf', category: 'Anmeldung' },
  { fileName: 'Liederbuch.zip', category: 'Allgemein' },
  { fileName: 'Anmeldung Sommerlager.pdf', category: 'Anmeldung' },
];

test('topics are sorted and the default topic comes last', () => {
  assert.deepEqual(downloadCategories(FILES), ['Anmeldung', 'Lager', 'Allgemein']);
  assert.deepEqual(downloadCategories([]), []);
});

test('the search needs every word, ignores case and accents', () => {
  assert.deepEqual(
    filterDownloads(FILES, 'sommer ANMELDUNG', '').map((f) => f.fileName),
    ['Anmeldung Sommerlager.pdf']
  );
  assert.equal(filterDownloads(FILES, '  ', '').length, 4);
  assert.equal(filterDownloads(FILES, 'liederbuch', '').length, 1);
  assert.equal(filterDownloads(FILES, 'zelt', '').length, 0);
});

test('a topic narrows the list and combines with the search', () => {
  assert.equal(filterDownloads(FILES, '', 'Anmeldung').length, 2);
  assert.deepEqual(
    filterDownloads(FILES, 'sommerlager', 'Lager').map((f) => f.fileName),
    ['Packliste Sommerlager.pdf']
  );
  assert.equal(filterDownloads([{ fileName: 'a.pdf', category: '' }], '', 'Allgemein').length, 1);
});

test('search combines file name and topic, respecting the chosen tab and original order', () => {
  assert.deepEqual(filterDownloads(FILES, 'anmeldung pdf', ''), [FILES[1], FILES[3]]);
  assert.deepEqual(filterDownloads(FILES, 'anmeldung pdf', 'Lager'), []);
  assert.deepEqual(filterDownloads(FILES, 'dpsg anmeldung', 'Anmeldung'), [FILES[1]]);
  const other = { fileName: 'Lieder.pdf', category: '' };
  assert.deepEqual(filterDownloads([other], 'allgemein', ''), [other]);
});

test('accepts German spellings without collapsing literal ue in file names', () => {
  const file = { fileName: 'Größe Aufna\u0308her.pdf', category: 'Ausrüstung' };
  const literal = { fileName: 'Steuerung.pdf', category: 'Info' };
  assert.deepEqual(filterDownloads([file], 'groesse ausrustung Aufnaeher', ''), [file]);
  assert.deepEqual(filterDownloads([literal], 'steurung', ''), []);
  assert.deepEqual(filterDownloads([literal], 'steuerung', ''), [literal]);
});

test('accepts mixed spellings within one word and preserves literal digraphs', () => {
  const file = { fileName: 'Türschlösser.pdf', category: 'Material' };
  const compound = { fileName: 'Feuerwehrtüren.pdf', category: 'Material' };
  for (const query of ['Türschloesser', 'Tuerschlösser', 'Turschloesser', 'tuerschloesser']) {
    assert.deepEqual(filterDownloads([file], query, ''), [file]);
  }
  assert.deepEqual(filterDownloads([compound], 'Feuerwehrtueren', ''), [compound]);
  assert.deepEqual(filterDownloads([compound], 'Feurwehrtueren', ''), []);
  assert.deepEqual(filterDownloads([file], 'tuerschloesser.pdf', ''), [file]);
  assert.deepEqual(filterDownloads([file], 'tuerschloesser.p.f', ''), []);
  assert.deepEqual(filterDownloads([file], '[', ''), []);
});
