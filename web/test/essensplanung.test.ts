import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aenderungText,
  beitrittUrl,
  datumKurz,
  planungUrl,
  tokenAusHash,
} from '../src/lib/essensplanung.ts';
import {
  fuerText,
  getippteZutat,
  leseMenge,
  mengeFeld,
  zutatWahl,
} from '../src/lib/essensplanungGerichte.ts';
import { mengeText } from '../../api/lib/essen-gerichte-model.ts';
import {
  AENDERUNG_TEXTE,
  leseFaktor,
  mahlzeitStand,
  tagStand,
} from '../../api/lib/essen-planung-model.ts';
import { faktorFeld, faktorText } from '../src/lib/essensplanungEinplanung.ts';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ01234-_';

test('tokens are read only from the expected fragment parameter', () => {
  assert.equal(tokenAusHash(`#t=${TOKEN}`, 't'), TOKEN);
  assert.equal(tokenAusHash(`#t=${TOKEN}`, 'b'), null);
  assert.equal(tokenAusHash('#t=zu-kurz', 't'), null);
  assert.equal(tokenAusHash('', 't'), null);
});

test('links carry the token in the fragment and round-trip', () => {
  const url = new URL(planungUrl(TOKEN, 'https://example.org'));
  assert.equal(url.pathname, '/essensplanung/planung');
  assert.equal(url.search, '');
  assert.equal(tokenAusHash(url.hash, 't'), TOKEN);
  assert.equal(tokenAusHash(new URL(beitrittUrl(TOKEN, 'https://example.org')).hash, 'b'), TOKEN);
});

test('changes read as a sentence with name and day', () => {
  assert.equal(datumKurz('2027-08-01'), 'So., 01.08.2027');
  assert.equal(
    aenderungText({
      seq: 1,
      at: '2027-07-01T10:00:00Z',
      wer: 'Kim',
      aktion: 'mahlzeit-geaendert',
      details: { name: 'Brunch', datum: '2027-08-01' },
    }),
    'Kim hat eine Mahlzeit geändert: Brunch (So., 01.08.2027)'
  );
  assert.equal(
    aenderungText({
      seq: 2,
      at: '',
      wer: '',
      aktion: 'mitglied-beigetreten',
      details: { name: 'Kim' },
    }),
    'Jemand ist beigetreten'
  );
});

test('changes of participants and groups at a meal read apart', () => {
  const text = (aktion: string, details: Record<string, unknown>) =>
    aenderungText({ seq: 3, at: '', wer: 'Kim', aktion, details });
  assert.equal(
    text('teilnehmende-neu', { name: 'Wö', anzahl: 10 }),
    'Kim hat Teilnehmende hinzugefügt: 10 Wö'
  );
  assert.equal(
    text('teilnehmende-geloescht', { name: 'Wö', anzahl: 10 }),
    'Kim hat Teilnehmende entfernt: 10 Wö'
  );
  assert.equal(
    text('mahlzeit-gruppen', { name: 'Frühstück', datum: '2027-08-01', gruppe: 'Wö', isst: false }),
    'Kim nimmt eine Gruppe aus einer Mahlzeit: Wö bei Frühstück (So., 01.08.2027)'
  );
  assert.equal(
    text('mahlzeit-gruppen', { name: 'Frühstück', datum: '2027-08-01', gruppe: 'Wö', isst: true }),
    'Kim lässt eine Gruppe mitessen: Wö bei Frühstück (So., 01.08.2027)'
  );
});

test('amounts accept a comma and stay empty without a number', () => {
  assert.equal(leseMenge('1,5'), 1.5);
  assert.equal(leseMenge(' 200 '), 200);
  assert.equal(leseMenge('1.500'), 1500);
  assert.equal(leseMenge('1.500,5'), 1500.5);
  assert.equal(leseMenge('1.5'), 1.5);
  assert.equal(leseMenge('0.250'), 0.25);
  assert.ok(Number.isNaN(leseMenge('1.50.0')));
  assert.equal(leseMenge(''), null);
  assert.ok(Number.isNaN(leseMenge('zwei')));
  assert.equal(mengeFeld(1.5), '1,5');
});

test('amount labels round in German and use ATG only for mass', () => {
  assert.equal(mengeText(null, 'g'), null);
  assert.equal(mengeText(2, null), null);
  assert.equal(mengeText(1500, 'g'), '1.500 g');
  assert.equal(mengeText(null, null), null);
  assert.equal(mengeText(1234.5675, 'kg', true), '1.234,568 kg (ATG)');
  assert.equal(mengeText(3, 'stueck', true), '3 Stück');
  assert.equal(mengeText(1.2344, 'Dose', true), '1,234 Dose');
});

test('a line names for whom it is only when not for everyone', () => {
  const zeile = {
    id: 1,
    etag: '',
    position: 1,
    planungZutatId: 1,
    menge: null,
    einheit: null,
    fest: false,
    fuerAlles: true,
    fuerVegetarisch: true,
    fuerVegan: true,
    ohne: [],
    nur: [],
    hinweis: '',
  };
  assert.equal(fuerText(zeile), null);
  assert.equal(fuerText({ ...zeile, fuerAlles: false }), 'nur vegetarisch, vegan');
});

test('planned dishes read with factor, place and the delete versions', () => {
  assert.equal(faktorText(1), '');
  assert.equal(faktorText(0.5), '×0,5');
  assert.equal(faktorFeld(1.25), '1,25');
  assert.equal(leseFaktor('0,5'), 0.5);
  assert.ok(Number.isNaN(leseFaktor('halb')));
  assert.equal(
    aenderungText({
      seq: 3,
      at: '',
      wer: 'Kim',
      aktion: 'einplanung-geaendert',
      details: { name: 'Chili', mahlzeit: 'Abendessen', datum: '2027-08-01', verschoben: true },
    }),
    'Kim hat ein Gericht verschoben: Chili bei Abendessen (So., 01.08.2027)'
  );
  const einplanung = (etag: string) => ({
    id: 1,
    etag,
    gerichtId: 1,
    position: 1,
    faktor: 1,
    zustaendigId: null,
    zustaendig: '',
    status: 'offen' as const,
    verbrauch: [],
  });
  const mahlzeit = {
    id: 1,
    etag: '"0000000000000002"',
    position: 1,
    kennung: '1_1',
    name: 'Frühstück',
    uhrzeit: null,
    einplanungen: [einplanung('"0000000000000005"')],
    ohneGruppen: [],
  };
  assert.equal(mahlzeitStand(mahlzeit), '"0000000000000005"');
  assert.equal(
    tagStand({ id: 1, etag: '"0000000000000009"', datum: '', nummer: 1, mahlzeiten: [mahlzeit] }),
    '"0000000000000009"'
  );
});

test('every kind of change has its own text, a chosen shop is named', () => {
  const text = (aktion: string, details: Record<string, unknown> = { name: 'Salz' }) =>
    aenderungText({ seq: 4, at: '', wer: 'Kim', aktion, details });
  for (const aktion of Object.keys(AENDERUNG_TEXTE))
    assert.doesNotMatch(text(aktion), /etwas geändert/, aktion);
  assert.notEqual(text('bestand-neu'), text('bestand-geloescht'));
  assert.equal(
    text('zutat-geschaeft', { name: 'Salz', geschaeft: 'Metro' }),
    'Kim hat ein Geschäft gewählt: Salz bei Metro'
  );
  assert.equal(
    text('zutat-geschaeft', { name: 'Salz', geschaeft: null }),
    'Kim hat ein Geschäft entfernt: Salz'
  );
  assert.match(
    text('einplanung-abgehakt', { name: 'Chili', status: 'gekocht' }),
    /^Kim hat ein Gericht als gekocht abgehakt: Chili/
  );
  assert.match(
    text('einplanung-abgehakt', { name: 'Chili', status: 'offen' }),
    /^Kim hat ein Gericht wieder offen gesetzt: Chili/
  );
  assert.equal(
    text('einkauf-abgehakt', { name: 'Cola', einkauf: 'Metro' }),
    'Kim hat beim Einkaufen abgehakt: Cola in „Metro“'
  );
  assert.equal(
    text('einkauf-geaendert', { name: 'Metro', abgeschlossen: true }),
    'Kim hat einen Einkauf abgeschlossen: Metro'
  );
  assert.notEqual(text('einkauf-regel'), text('einkauf-verschoben'));
});

test('a typed ingredient name is trimmed and uses the first match, umlauts count', () => {
  const vorschlaege = [
    { key: 'p:7', value: 'Öl' },
    { key: 'z:3', value: 'Oliven' },
    { key: 'z:5', value: 'öl' },
  ];
  assert.equal(getippteZutat(vorschlaege, 'Ol'), undefined);
  assert.equal(getippteZutat(vorschlaege, ' o\u0308l '), vorschlaege[0]);
  assert.deepEqual(zutatWahl(getippteZutat(vorschlaege, 'oliven')!), { art: 'zentral', id: 3 });
  assert.deepEqual(zutatWahl(vorschlaege[0]), { art: 'planung', id: 7 });
});

test('lines taken over from a recipe read as added ingredients', () => {
  const text = (details: Record<string, unknown>) =>
    aenderungText({ seq: 4, at: '', wer: 'Kim', aktion: 'gericht-zutaten-neu', details });
  assert.equal(
    text({ gericht: 'Chili', anzahl: 1, namen: ['Zwiebeln'] }),
    'Kim hat eine Zutat in „Chili“ hinzugefügt: Zwiebeln'
  );
  assert.equal(
    text({ gericht: 'Chili', anzahl: 3, namen: ['Zwiebeln', 'Hackfleisch', 'Salz'] }),
    'Kim hat 3 Zutaten in „Chili“ hinzugefügt: Zwiebeln, Hackfleisch, Salz'
  );
  // Many lines: only the number
  assert.equal(
    text({ gericht: 'Chili', anzahl: 12, namen: ['Zwiebeln', 'Hackfleisch'] }),
    'Kim hat 12 Zutaten in „Chili“ hinzugefügt'
  );
  assert.equal(text({ gericht: 'Chili', anzahl: 2 }), 'Kim hat 2 Zutaten in „Chili“ hinzugefügt');
});
