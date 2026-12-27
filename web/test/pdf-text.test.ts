import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pdfText } from '../src/lib/pdfText';

test('pdfText keeps what the standard fonts print and drops emoji and symbols', () => {
  assert.equal(pdfText('🟠 Wölfling'), 'Wölfling');
  assert.equal(pdfText('🐦‍🔥 Leiter*in'), 'Leiter*in');
  assert.equal(pdfText('„Größe“ – 5 € · ß'), '„Größe“ – 5 € · ß');
  assert.equal(pdfText('Ștefan ✓ ok'), 'Stefan ok');
  assert.equal(pdfText('Zeile 1 ⚠\nZeile 2'), 'Zeile 1\nZeile 2');
});

test('pdfText keeps a gap for tabs and other spaces', () => {
  assert.equal(pdfText('Seile\t5'), 'Seile 5');
  assert.equal(pdfText('5\u202Fkg Mehl\u00A0und\u2009Salz'), '5 kg Mehl und Salz');
  assert.equal(pdfText('A\t\tB\nC'), 'A B\nC');
});

test('pdfText preserves normalized lines and cleans each unnormalized line', () => {
  assert.equal(pdfText(''), '');
  assert.equal(pdfText('Jörg Müller · 10,50 €'), 'Jörg Müller · 10,50 €');
  assert.equal(pdfText(' Jörg'), 'Jörg');
  assert.equal(pdfText('Jörg '), 'Jörg');
  assert.equal(pdfText('Jörg  Müller'), 'Jörg Müller');
  assert.equal(
    pdfText(' Jörg  Müller \n\nCafe\u0301\r\nA\uD800B\uDC00\nC🟠 \n'),
    'Jörg Müller\n\nCafe\nAB\nC\n'
  );
});
