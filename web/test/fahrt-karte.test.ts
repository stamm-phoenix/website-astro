import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entfernungText, genauigkeitText, standortFehlerText } from '../src/lib/fahrtKarte';

test('distance reads in metres near the house and in kilometres further away', () => {
  assert.equal(entfernungText(12), 'Du bist da');
  assert.equal(entfernungText(344), 'Noch ca. 340 m Luftlinie');
  assert.equal(entfernungText(996), 'Noch ca. 1 km Luftlinie');
  assert.equal(entfernungText(2345), 'Noch ca. 2,3 km Luftlinie');
});

test('only a rough position gets a note', () => {
  assert.equal(genauigkeitText(30), null);
  assert.equal(genauigkeitText(100), null);
  assert.equal(genauigkeitText(347), 'Dein Standort ist ungenau (± 350 m)');
});

test('each failure of the position says what to do', () => {
  assert.match(standortFehlerText(null), /kann deinen Standort nicht/);
  assert.match(standortFehlerText(1), /nicht freigegeben/);
  assert.match(standortFehlerText(2), /Ortung am Handy/);
  assert.match(standortFehlerText(3), /ins Freie/);
});

test('a town-only location never says the house is reached', () => {
  assert.equal(entfernungText(12, true), 'Du bist im Ort – das genaue Haus ist nicht bekannt');
  assert.equal(
    entfernungText(4600, true),
    'Noch ca. 5 km bis zum Ort – das genaue Haus ist nicht bekannt'
  );
});
