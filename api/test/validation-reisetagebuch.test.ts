import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readReiseFotoAngaben,
  readReiseOrtAnfrage,
  readReiseRoutenAnfrage,
  validateReiseBeitrag,
  validateReiseGesehen,
  validateReisePerson,
  validateReiseRolle,
  validateReiseTagebuch,
} from '../lib/validation/reisetagebuch';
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

test('a diary needs a title; the description is optional', () => {
  assert.deepEqual(validateReiseTagebuch({ titel: '  Schweden  ' }), {
    titel: 'Schweden',
    beschreibung: '',
  });
  assert.equal(
    fields(() => validateReiseTagebuch({ titel: ' ' })).titel,
    'Bitte den Titel angeben.'
  );
});

test('a post keeps its paragraphs and drops trailing spaces', () => {
  const value = validateReiseBeitrag({
    datum: '2026-07-24',
    text: ' Erster Absatz  \r\n\r\n\r\n\r\nZweiter ',
  });
  assert.equal(value.text, 'Erster Absatz\n\nZweiter');
  assert.deepEqual(value.fotos, []);
  assert.equal(value.lat, null);
  assert.equal(value.ort, '');
});

test('an empty post, a bad date, half a position and duplicate photos have German field errors', () => {
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24' })).text,
    'Bitte schreib einen Text oder füge Fotos hinzu.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-02-30', text: 'x' })).datum,
    'Bitte ein gültiges Datum eintragen.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24', text: 'x', lat: 59.3 })).ort,
    'Bitte wähle den Ort erneut.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24', fotos: [1, 1] })).fotos,
    'Ein Foto ist doppelt.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24', text: 'x', lat: 91, lon: 0 })).lat,
    'Der Ort ist ungültig. Bitte wähle ihn erneut.'
  );
});

test('a post with photos only is fine and positions are rounded', () => {
  const value = validateReiseBeitrag({
    datum: '2026-07-24',
    fotos: [3, 2],
    lat: 59.329312345,
    lon: 18.068598765,
  });
  assert.deepEqual(value.fotos, [3, 2]);
  assert.equal(value.lat, 59.329312);
  assert.equal(value.lon, 18.068599);
});

test('people are added by login with a known role', () => {
  assert.deepEqual(
    validateReisePerson({ login: ' Anna@Example.TEST ', name: 'Anna', rolle: 'autor' }),
    { login: 'anna@example.test', name: 'Anna', rolle: 'autor' }
  );
  assert.equal(
    fields(() => validateReisePerson({ login: 'anna', name: 'Anna', rolle: 'autor' })).login,
    'Bitte wähle eine Person aus der Liste.'
  );
  assert.ok(fields(() => validateReiseRolle({ rolle: 'admin' })).rolle);
  assert.equal(validateReiseRolle({ rolle: 'besucher' }), 'besucher');
});

test('seen posts are deduplicated', () => {
  assert.deepEqual(validateReiseGesehen({ beitraege: [4, 4, 5] }), [4, 5]);
  assert.ok(fields(() => validateReiseGesehen({ beitraege: ['x'] })).beitraege);
});

test('camera data that makes no sense is dropped instead of refusing the photo', () => {
  const gut = readReiseFotoAngaben(
    new URLSearchParams({
      aufgenommen: '2026-07-24T18:30:00',
      lat: '59.3293',
      lon: '18.0686',
      name: 'IMG_0001.jpg',
    })
  );
  assert.deepEqual(gut, {
    aufgenommenAm: '2026-07-24T18:30:00',
    lat: 59.3293,
    lon: 18.0686,
    name: 'IMG_0001.jpg',
  });
  const schlecht = readReiseFotoAngaben(
    new URLSearchParams({ aufgenommen: 'gestern', lat: '0', lon: '0', name: 'a\u0007b' })
  );
  assert.deepEqual(schlecht, { aufgenommenAm: null, lat: null, lon: null, name: 'ab' });
});

test('a place request is a search or a position', () => {
  assert.deepEqual(readReiseOrtAnfrage(new URLSearchParams({ suche: ' Uppsala  ' })), {
    suche: 'Uppsala',
  });
  assert.deepEqual(readReiseOrtAnfrage(new URLSearchParams({ lat: '1.5', lon: '2' })), {
    lat: 1.5,
    lon: 2,
  });
  assert.equal(
    fields(() => readReiseOrtAnfrage(new URLSearchParams({ lat: '1' }))).suche,
    'Bitte gib einen Ort ein.'
  );
});

test('a post at a place has an optional kind of place and the country of its point', () => {
  const value = validateReiseBeitrag({
    art: 'ort',
    datum: '2026-07-24',
    text: 'Text',
    lat: 59.8,
    lon: 17.6,
    land: 'SE',
    kategorie: 'zeltplatz',
    verkehrsmittel: 'zu_fuss',
  });
  // A means of travel belongs to posts on the way
  assert.deepEqual(
    [value.art, value.land, value.kategorie, value.verkehrsmittel, value.wegpunkte],
    ['ort', 'SE', 'zeltplatz', null, []]
  );
  const leer = validateReiseBeitrag({
    datum: '2026-07-24',
    text: 'Text',
    kategorie: '',
    verkehrsmittel: '',
  });
  assert.deepEqual([leer.land, leer.kategorie, leer.verkehrsmittel], [null, null, null]);
  // The country belongs to the point; a place typed without a point has none
  assert.equal(validateReiseBeitrag({ datum: '2026-07-24', text: 'T', land: 'SE' }).land, null);
  const falsch = fields(() =>
    validateReiseBeitrag({
      art: 'ort',
      datum: '2026-07-24',
      text: 'T',
      lat: 1,
      lon: 1,
      land: 'Schweden',
      kategorie: 'burg',
      verkehrsmittel: 'rakete',
    })
  );
  assert.equal(falsch.land, 'Das Land des Ortes ist ungültig. Bitte wähle den Ort erneut.');
  assert.equal(falsch.kategorie, 'Bitte eine gültige Auswahl für die Art des Ortes treffen.');
  assert.equal(falsch.verkehrsmittel, 'Bitte eine gültige Auswahl für das Verkehrsmittel treffen.');
});

test('a post on the way needs a means of travel and nothing else; it has no place', () => {
  const value = validateReiseBeitrag({
    art: 'unterwegs',
    datum: '2026-07-24',
    nach: 12,
    ort: 'Kiel',
    lat: 54.3,
    lon: 10.1,
    land: 'DE',
    kategorie: 'transport',
    verkehrsmittel: 'schiff',
    wegpunkte: [[57.123456, 11.987654]],
  });
  assert.deepEqual(
    [value.ort, value.lat, value.lon, value.land, value.kategorie, value.nach],
    ['', null, null, null, null, 12]
  );
  assert.deepEqual([value.verkehrsmittel, value.wegpunkte], ['schiff', [[57.12346, 11.98765]]]);
  assert.equal(validateReiseBeitrag({ datum: '2026-07-24', text: 'x', nach: null }).nach, null);
  assert.equal(validateReiseBeitrag({ datum: '2026-07-24', text: 'x' }).nach, undefined);
  assert.equal(
    fields(() => validateReiseBeitrag({ art: 'unterwegs', datum: '2026-07-24' })).verkehrsmittel,
    'Bitte wähle, wie ihr unterwegs wart.'
  );
  // A form from before the change sends an Anreise without a kind of post
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24', text: 'x', verkehrsmittel: 'bus' }))
      .verkehrsmittel,
    'Die Anreise ist jetzt ein eigener Beitrag „Unterwegs“. Lade die Seite neu und trag sie dort ein. Der Beitrag ist noch nicht gespeichert.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ art: 'fliegen', datum: '2026-07-24', text: 'x' })).art,
    'Bitte eine gültige Auswahl für die Art des Beitrags treffen.'
  );
  const strecke = 'Die Strecke ist ungültig. Bitte setz sie zurück und zieh sie neu.';
  const unterwegs = { art: 'unterwegs', datum: '2026-07-24', verkehrsmittel: 'bus' };
  assert.equal(
    fields(() => validateReiseBeitrag({ ...unterwegs, wegpunkte: [[91, 0]] })).wegpunkte,
    strecke
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ ...unterwegs, wegpunkte: [[1]] })).wegpunkte,
    strecke
  );
  assert.equal(
    fields(() =>
      validateReiseBeitrag({ ...unterwegs, wegpunkte: Array.from({ length: 21 }, () => [1, 1]) })
    ).wegpunkte,
    'Eine Strecke hat höchstens 20 Zwischenpunkte. Entferne einige.'
  );
  assert.equal(
    fields(() => validateReiseBeitrag({ datum: '2026-07-24', text: 'x', nach: 'a' })).nach,
    'Die Reihenfolge ist ungültig. Bitte wähle sie erneut.'
  );
});

test('a course to route has a kind of road and two to 22 points', () => {
  assert.deepEqual(
    readReiseRoutenAnfrage(new URLSearchParams('art=weg&punkte=50,8;50.5,8.2;51,9')),
    {
      art: 'weg',
      punkte: [
        { lat: 50, lon: 8 },
        { lat: 50.5, lon: 8.2 },
        { lat: 51, lon: 9 },
      ],
    }
  );
  assert.equal(
    fields(() => readReiseRoutenAnfrage(new URLSearchParams('art=flug&punkte=50,8;51,9'))).art,
    'Bitte wähle ein Verkehrsmittel mit Straßen oder Wegen.'
  );
  assert.equal(
    fields(() => readReiseRoutenAnfrage(new URLSearchParams('art=weg&punkte=50,8'))).punkte,
    'Die Strecke ist ungültig. Bitte setz sie zurück und zieh sie neu.'
  );
  assert.equal(
    fields(() => readReiseRoutenAnfrage(new URLSearchParams('art=weg&punkte=50,8;95,1'))).punkte,
    'Die Strecke ist ungültig. Bitte setz sie zurück und zieh sie neu.'
  );
  for (const punkte of ['50,8;,', '50,;51,9', '50,8,7;51,9']) {
    assert.equal(
      fields(() => readReiseRoutenAnfrage(new URLSearchParams({ art: 'weg', punkte }))).punkte,
      'Die Strecke ist ungültig. Bitte setz sie zurück und zieh sie neu.'
    );
  }
});
