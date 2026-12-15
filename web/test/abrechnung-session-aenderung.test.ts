import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  setzeBetraegeZurueck,
  setzeBetrag,
  setzeLeihAnzahl,
  setzeLeihTage,
  setzeLeihgebuehrenZurueck,
} from '../src/lib/abrechnungSessionAenderung';
import { emptySession } from '../../api/lib/abrechnung-session';

test('count and days of a Material change independently', () => {
  const session = emptySession();
  setzeLeihAnzahl(session, 'zelt', 3);
  assert.deepEqual(session.leihgebuehren.zelt, { count: 3, days: null });
  setzeLeihTage(session, 'zelt', 5);
  assert.deepEqual(session.leihgebuehren.zelt, { count: 3, days: 5 });
  setzeLeihTage(session, 'zelt', null);
  assert.deepEqual(session.leihgebuehren.zelt, { count: 3, days: null });
  setzeLeihgebuehrenZurueck(session);
  assert.deepEqual(session.leihgebuehren, {});
});

test('a changed amount is kept, and null takes the CampFlow amount again', () => {
  const session = emptySession();
  setzeBetrag(session, 'a', -1200);
  setzeBetrag(session, 'b', 500);
  assert.deepEqual(session.betraege, { a: -1200, b: 500 });
  setzeBetrag(session, 'a', null);
  assert.deepEqual(session.betraege, { b: 500 });
  setzeBetraegeZurueck(session);
  assert.deepEqual(session.betraege, {});
});
