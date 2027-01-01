import { describe, expect, test } from 'bun:test';
import type { ReiseBeitrag } from 'api/lib/reisetagebuch-model';
import type { StaffNikolausFahrtStop } from '../../modules/generated/web/src/lib/types/nikolausStaff';
import { visitMutation, visitOperationId } from './nikolaus-fahrt';
import { canEditPost, postInput } from './reise-beitrag';

const post: ReiseBeitrag = {
  id: 12, etag: '"2"', art: 'ort', datum: '2026-08-03', reihenfolge: 1024,
  titel: 'Am See', text: 'Am Ufer angekommen.', ort: 'See', lat: 48, lon: 12,
  land: 'DE', kategorie: 'natur', verkehrsmittel: null, wegpunkte: [],
  autor: 'leitende@example.invalid', autorName: 'Alex',
  autoren: [{ login: 'leitende@example.invalid', name: 'Alex' }],
  fotos: [{ id: 3, breite: 1200, hoehe: 900, aufgenommenAm: null, lat: null, lon: null }],
  reaktionen: [], kommentare: [],
};

describe('Reisetagebuch', () => {
  const values = { date: '2026-08-03', title: 'Neuer Titel', text: 'Text', place: 'See' };

  test('keeps post metadata and photos when only text changes', () => {
    expect(postInput('ort', values, post)).toMatchObject({
      titel: 'Neuer Titel', ort: 'See', lat: 48, lon: 12, land: 'DE', kategorie: 'natur', fotos: [3],
    });
  });

  test('clears coordinates of a renamed place', () => {
    expect(postInput('ort', { ...values, place: 'Berge' }, post)).toMatchObject({
      ort: 'Berge', lat: null, lon: null, land: null, fotos: [3],
    });
  });

  test('rejects invalid dates and missing or unknown modes for unterwegs posts', () => {
    expect(() => postInput('ort', { ...values, date: '2026-02-31' })).toThrow('gültiges Datum');
    expect(() => postInput('unterwegs', { ...values, mode: 'unknown' })).toThrow('Verkehrsmittel');
    expect(postInput('unterwegs', { ...values, mode: 'zug' })).toMatchObject({
      ort: '', verkehrsmittel: 'zug', fotos: [],
    });
  });

  test('allows owners and listed co-authors to edit', () => {
    expect(canEditPost({ rolle: 'besitzer', login: 'owner' }, post)).toBe(true);
    expect(canEditPost({ rolle: 'autor', login: 'LEITENDE@example.invalid' }, post)).toBe(true);
    expect(canEditPost({ rolle: 'autor', login: 'another' }, post)).toBe(false);
    expect(canEditPost({ rolle: 'besucher', login: 'leitende@example.invalid' }, post)).toBe(false);
  });
});

describe('Nikolaus-Fahrt', () => {
  const stop: StaffNikolausFahrtStop = {
    bookingId: '4', slotKey: '2026-12-05T17:00', visitVersion: 'a'.repeat(64),
    order: 2, plannedArrival: '17:10', moved: false, visited: false, visitedAt: '',
    familyName: 'Muster', phone: '', street: '', postalCode: '', city: '', addressNotes: '',
    childrenCount: 2, withKrampus: false, hidingPlace: '', notes: '', location: null,
  };

  test('sends the loaded visit identity and version for mark and undo', () => {
    const operationId = visitOperationId();
    expect(operationId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(visitMutation(stop, operationId)).toEqual({
      bookingId: '4', slotKey: '2026-12-05T17:00', version: 'a'.repeat(64), visited: true, operationId,
    });
    expect(visitMutation({ ...stop, visited: true }, operationId).visited).toBe(false);
  });
});
