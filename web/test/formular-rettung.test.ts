import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { wahlAusText } from '../src/lib/abstimmungen';
import { einstellungenAusText } from '../src/lib/essensplanungSteuerung';
import { rescueValues } from '../src/lib/geretteteEingaben';
import { readRescueValue } from '../src/lib/rettungsSpeicher';
import { RESCUE_KEY } from '../src/lib/staffStorageKeys';
import { installDom, reset, storage } from './fixtures/rettungDom';

let removeDom: () => void = () => {};
before(() => (removeDom = installDom()));
after(() => removeDom());
beforeEach(() => reset());

function copies(record: string, field: string, older: unknown, newer: unknown): void {
  assert.equal(
    rescueValues(record, 'Entwurf', '', [
      { key: field, kind: 'custom', value: JSON.stringify(newer) },
    ]),
    true
  );
  const current = JSON.parse([...storage.entries.values()][0]);
  current.savedAt -= 1;
  current.fields[0].value = JSON.stringify(older);
  storage.setItem(RESCUE_KEY, JSON.stringify(current));
}

test('invalid saved votes leave a previous selection available', () => {
  const record = 'abstimmung-antwort:4';
  const field = 'Deine Antwort#custom';
  for (const invalid of [{}, { gewaehlt: 'defekt', vielleicht: [] }]) {
    storage.entries.clear();
    copies(record, field, { gewaehlt: [2, 9], vielleicht: [3] }, invalid);
    const kept = readRescueValue(record, '', Date.now(), field, (raw) =>
      wahlAusText(raw, new Set([2, 3]))
    );
    assert.deepEqual(kept?.value, { gewaehlt: [2], vielleicht: [3] });
    assert.equal(storage.length, 2);
    kept?.consume();
    assert.equal(storage.getItem(RESCUE_KEY), null);
    assert.equal(storage.length, 1);
  }
  assert.deepEqual(wahlAusText('[]', new Set([2])), { gewaehlt: [], vielleicht: [] });
});

test('invalid saved template rows leave previous settings available', () => {
  const record = 'essen-einstellungen';
  const field = 'Einstellungen und Vorlagen#custom';
  const form = {
    anlegenExtern: true,
    whitelist: 'example.test',
    aufbewahrungMonate: '6',
    wartung: false,
    vorlageGruppen: [{ key: 1, name: 'Kinder', faktor: '0,75' }],
    vorlageMahlzeiten: [{ key: 2, name: 'Frühstück' }],
  };
  for (const broken of [{ vorlageGruppen: [null] }, { vorlageMahlzeiten: [null] }]) {
    storage.entries.clear();
    copies(record, field, { etag: 'alt', form }, { etag: 'neu', form: { ...form, ...broken } });
    const kept = readRescueValue(record, null, Date.now(), field, einstellungenAusText);
    assert.equal(kept?.value.etag, 'alt');
    assert.equal(kept?.value.form.vorlageGruppen[0]?.faktor, '0,75');
    assert.equal(kept?.value.form.vorlageMahlzeiten[0]?.name, 'Frühstück');
    assert.equal(storage.length, 2);
    kept?.consume();
    assert.equal(storage.getItem(RESCUE_KEY), null);
    assert.equal(storage.length, 1);
  }
});
