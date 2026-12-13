import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { nameStimmt } from '../src/lib/reisetagebuchLoeschen';

describe('nameStimmt', () => {
  test('accepts the title, ignoring case and extra spaces', () => {
    assert.equal(nameStimmt('Sommerlager Schweden 2026', 'Sommerlager Schweden 2026'), true);
    assert.equal(nameStimmt('  sommerlager  schweden 2026 ', 'Sommerlager Schweden 2026'), true);
  });

  test('refuses other or empty text', () => {
    assert.equal(nameStimmt('Sommerlager', 'Sommerlager Schweden 2026'), false);
    assert.equal(nameStimmt('', 'Sommerlager'), false);
    assert.equal(nameStimmt('   ', '  '), false);
  });
});

describe('nameStimmt with phone punctuation', () => {
  test('treats typographic quotes, apostrophes and dashes as plain ones', () => {
    assert.equal(nameStimmt('Rover’s Tour', "Rover's Tour"), true);
    assert.equal(nameStimmt('Lager „Nord“', 'Lager "Nord"'), true);
    assert.equal(nameStimmt('Lager 2026 – Nord', 'Lager 2026 - Nord'), true);
  });

  test('matches composed and decomposed umlauts', () => {
    assert.equal(nameStimmt('Fahrt nach München', 'Fahrt nach München'), true);
  });
});
