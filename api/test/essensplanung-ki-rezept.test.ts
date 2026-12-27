import assert from 'node:assert/strict';
import test from 'node:test';
import { leseKiRezept, nachName, rezeptKandidaten } from '../lib/essen-ki-rezept';
import { KATALOG, SPAGHETTI, katalogZutat } from './fixtures/essen-ki';

test('recipe matching preserves German name equality, candidate order and key precedence', () => {
  const eigeneZutat = { ...SPAGHETTI, zutatId: null, name: 'Öl' };
  const katalog = { ...KATALOG, zutaten: [katalogZutat(21, 'öl')] };
  const kandidaten = rezeptKandidaten(katalog, [eigeneZutat]);

  assert.equal(nachName(kandidaten, 'O\u0308L'), kandidaten[0]);
  assert.equal(nachName(kandidaten, 'Ol'), undefined);
  assert.equal(nachName(kandidaten, ' Öl '), undefined);

  const zeile = { menge: 100, einheit: 'g' };
  const rezept = leseKiRezept(
    {
      rezeptPersonen: 4,
      zeilen: [
        { ...zeile, name: ' O\u0308L ', key: 'z999' },
        { ...zeile, name: 'Ol', key: null },
        { ...zeile, name: 'Öl', key: 'z21' },
      ],
    },
    kandidaten,
    4
  );
  assert.deepEqual(
    rezept.zeilen.map(({ zutat }) => zutat),
    [{ planungZutatId: eigeneZutat.id }, null, { zutatId: 21 }]
  );
});
