import assert from 'node:assert/strict';
import test from 'node:test';
import { mahlzeitOrt, ortText } from '../src/lib/essensplanungOrt';
import { portionenText } from '../src/lib/essensplanungTeilnehmende';

test('the place of a meal or dish reads as day and meal, never as an ID', () => {
  assert.equal(ortText('1_2'), 'Tag 1, Mahlzeit 2');
  assert.equal(ortText('3_5_2'), 'Tag 3, Mahlzeit 5');
  assert.equal(mahlzeitOrt({ kennung: '2_4', name: 'Abendessen' }), 'Tag 2, Abendessen');
});

test('portions are whole from ten on and keep one decimal below', () => {
  assert.equal(portionenText(47.3), '47');
  assert.equal(portionenText(36.8), '37');
  assert.equal(portionenText(2.5), '2,5');
  assert.equal(portionenText(8), '8');
});
