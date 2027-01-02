import { afterEach, expect, test } from 'bun:test';
import type { ReiseTagebuch } from 'api/lib/reisetagebuch-model';
import { bindSession } from '../../connection/api';
import { diaryPeople } from './reise-personen';
import { diaryPresentation } from './reise-praesentation';

const realFetch = globalThis.fetch;
const path = '/api/intern/reisetagebuch/1';
const diary: ReiseTagebuch = {
  id: 1, etag: '"2"', titel: 'Sommerlager', beschreibung: '', rolle: 'besitzer', login: 'alex@example.invalid',
  personen: [{ id: 3, login: 'alex@example.invalid', name: 'Alex', rolle: 'besitzer' }],
  beitraege: [], gaeste: [{ id: 10, name: 'Robin', email: 'robin@example.invalid', status: 'angefragt' }],
  gastLink: { link: null, autoFreigabe: false },
};

afterEach(() => {
  globalThis.fetch = realFetch;
  bindSession(null, null);
});

test('only owners get guest management actions and the last owner cannot be demoted', async () => {
  bindSession('test', null);
  globalThis.fetch = async () => Response.json(diary);
  const owner = await diaryPeople(path);
  expect(owner.rows[0].actions).toBeUndefined();
  expect(owner.rows[1].actions?.map(({ label }) => label)).toEqual(['Zugang freigeben', 'Anfrage ablehnen']);
  globalThis.fetch = async () => Response.json({ ...diary, rolle: 'besucher' });
  const visitor = await diaryPeople(path);
  expect(visitor.actions).toBeUndefined();
  expect(visitor.rows.every(({ actions, detail }) => !actions && !detail)).toBe(true);
});

test('the presentation retains its active slide on local actions', async () => {
  const section = diaryPresentation(path, {
    ...diary,
    beitraege: [{
      id: 7, etag: '"1"', art: 'ort', datum: '2027-08-03', reihenfolge: 1,
      titel: 'Am See', text: '', ort: 'See', lat: null, lon: null, land: null,
      kategorie: null, verkehrsmittel: null, wegpunkte: [], autor: 'alex@example.invalid',
      autorName: 'Alex', autoren: [], reaktionen: [], kommentare: [],
      fotos: [{ id: 12, breite: 150, hoehe: 100, aufgenommenAm: null, lat: null, lon: null }],
    }],
  });
  await section.actions?.find(({ label }) => label === 'Nächste Folie')?.run({});
  const day = await section.reload?.();
  expect(day?.description).toBe('Folie 2 von 3');
  await day?.actions?.find(({ label }) => label === 'Nächste Folie')?.run({});
  const photo = await day?.reload?.();
  expect(photo?.rows[0].imagePath).toBe(`${path}/fotos/12?groesse=gross`);
});
