import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateReiseKommentar,
  validateReiseReaktion,
} from '../lib/validation/reisetagebuch-reaktionen';
import { ValidationError } from '../lib/validation/errors';

function fields(run: () => unknown): Record<string, string> {
  try {
    run();
  } catch (error: unknown) {
    assert.ok(error instanceof ValidationError);
    return error.fields;
  }
  assert.fail('expected a ValidationError');
}

test('a reaction is any single emoji on a post or a photo', () => {
  assert.deepEqual(validateReiseReaktion({ beitragId: 3, emoji: '🔥' }), {
    beitragId: 3,
    fotoId: null,
    emoji: '🔥',
  });
  assert.equal(validateReiseReaktion({ beitragId: 3, fotoId: 4, emoji: '❤️' }).fotoId, 4);
  assert.equal(validateReiseReaktion({ beitragId: 3, emoji: '🍕' }).emoji, '🍕');
  assert.equal(validateReiseReaktion({ beitragId: 3, emoji: '👍🏽' }).emoji, '👍🏽');
  assert.equal(validateReiseReaktion({ beitragId: 3, emoji: '🇱🇰' }).emoji, '🇱🇰');
  assert.equal(validateReiseReaktion({ beitragId: 3, emoji: '👨‍👩‍👧' }).emoji, '👨‍👩‍👧');
  // Without the variation selector a phone may send the plain symbol; it counts as the emoji
  assert.equal(validateReiseReaktion({ beitragId: 3, emoji: '❤' }).emoji, '❤️');
  for (const kein of ['a', '1', '👍👍', '<b>', '', 'Hallo 👋']) {
    assert.equal(
      fields(() => validateReiseReaktion({ beitragId: 3, emoji: kein })).emoji,
      'Bitte wähle ein einzelnes Emoji.',
      kein
    );
  }
  assert.equal(
    fields(() => validateReiseReaktion({ beitragId: 'x', emoji: '🔥' })).beitragId,
    'Der Beitrag ist ungültig. Lade die Seite neu.'
  );
});

test('a comment keeps its paragraphs and is neither empty nor too long', () => {
  assert.equal(
    validateReiseKommentar({ beitragId: 1, text: ' Hallo\r\n\r\n\r\nTschüss ' }).text,
    'Hallo\n\nTschüss'
  );
  assert.equal(
    fields(() => validateReiseKommentar({ beitragId: 1, text: '   ' })).text,
    'Bitte schreib einen Kommentar.'
  );
  assert.equal(
    fields(() => validateReiseKommentar({ beitragId: 1, text: 'x'.repeat(2001) })).text,
    'Ein Kommentar darf höchstens 2000 Zeichen lang sein.'
  );
});
