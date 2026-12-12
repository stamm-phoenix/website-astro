import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import * as taskDirectory from '../lib/task-directory';
import {
  ReisePerson,
  ReisePersonen,
  ReiseTagebuchItem,
  ReiseTagebuecher,
} from '../endpoints/intern-reisetagebuch';
import { ReiseFotos } from '../endpoints/intern-reisetagebuch-beitraege';
import type { ReiseTagebuch, ReiseTagebuchKarte } from '../lib/reisetagebuch-model';
import {
  ANNA,
  BEN,
  CARLA,
  beitrag,
  call,
  einladen,
  hochladen,
  jpeg,
  lade,
  neuesTagebuch,
  setup,
  tagebuch,
} from './fixtures/reisetagebuch';

dbTest('a new diary is private to its owner and the name comes from the directory', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  const eigenes = await tagebuch(id);
  assert.equal(eigenes.rolle, 'besitzer');
  assert.deepEqual(
    eigenes.personen.map((p) => [p.login, p.name, p.rolle]),
    [[ANNA, 'Anna Autorin', 'besitzer']]
  );
  assert.equal((await lade(id, BEN)).status, 404);
  const liste = await call(ReiseTagebuecher, { login: BEN, method: 'GET' });
  assert.deepEqual((liste.jsonBody as { tagebuecher: unknown[] }).tagebuecher, []);
});

dbTest('owners invite people; co-authors write, visitors only read', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  assert.equal((await einladen(id, BEN, 'autor')).status, 201);
  assert.equal((await einladen(id, CARLA, 'besucher')).status, 201);
  // Nobody but an owner invites
  assert.equal((await einladen(id, 'dora@example.test', 'besucher', BEN)).status, 403);
  // Only accounts of the directory of the Leitende
  assert.equal((await einladen(id, 'dora@example.test', 'besucher')).status, 400);
  // Twice is refused with a message
  const doppelt = await einladen(id, BEN, 'besucher');
  assert.equal(doppelt.status, 409);
  assert.match(String((doppelt.jsonBody as { message: string }).message), /schon Zugang/);

  const foto = await hochladen(id, BEN);
  assert.equal((await beitrag(id, [foto.id], BEN)).status, 201);
  assert.equal(
    (
      await call(ReiseFotos, {
        login: CARLA,
        method: 'POST',
        params: { id: String(id) },
        body: await jpeg(),
      })
    ).status,
    403
  );
  assert.equal((await beitrag(id, [], CARLA)).status, 403);

  const sicht = await tagebuch(id, CARLA);
  assert.equal(sicht.beitraege.length, 1);
  assert.equal(sicht.beitraege[0].autorName, 'ben');
  assert.equal(sicht.beitraege[0].fotos[0].id, foto.id);
  assert.equal(sicht.beitraege[0].gesehen, undefined);

  const karten = await call(ReiseTagebuecher, { login: CARLA, method: 'GET' });
  const [karte] = (karten.jsonBody as { tagebuecher: ReiseTagebuchKarte[] }).tagebuecher;
  assert.deepEqual(
    { ...karte },
    {
      id,
      titel: 'Schweden',
      rolle: 'besucher',
      von: '2026-07-24',
      bis: '2026-07-24',
      beitraege: 1,
      fotos: 1,
      titelFoto: foto.id,
    }
  );
});

dbTest('the last owner stays; others may leave or be removed', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'besucher');
  const personen = (await tagebuch(id)).personen;
  const anna = personen.find((p) => p.login === ANNA)!;
  const ben = personen.find((p) => p.login === BEN)!;
  const rolle = (login: string, personId: number, neu: string) =>
    call(ReisePerson, {
      login,
      method: 'PATCH',
      params: { id: String(id), personId: String(personId) },
      body: { rolle: neu },
    });
  const entfernen = (login: string, personId: number) =>
    call(ReisePerson, {
      login,
      method: 'DELETE',
      params: { id: String(id), personId: String(personId) },
    });

  assert.equal((await rolle(ANNA, anna.id, 'autor')).status, 409);
  assert.equal((await entfernen(ANNA, anna.id)).status, 409);
  assert.equal((await rolle(BEN, ben.id, 'besitzer')).status, 403);
  assert.equal((await entfernen(BEN, anna.id)).status, 403);

  assert.equal((await rolle(ANNA, ben.id, 'besitzer')).status, 200);
  const verlassen = await entfernen(ANNA, anna.id);
  assert.equal(verlassen.status, 200);
  assert.deepEqual(verlassen.jsonBody, { verlassen: true });
  assert.equal((await lade(id, ANNA)).status, 404);
  assert.equal((await tagebuch(id, BEN)).rolle, 'besitzer');
});

dbTest('only owners rename or delete a diary; deleting removes its files', async (t) => {
  const blobs = setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  const foto = await hochladen(id);
  await beitrag(id, [foto.id]);
  const { etag } = await tagebuch(id);
  const umbenennen = (login: string) =>
    call(ReiseTagebuchItem, {
      login,
      method: 'PATCH',
      params: { id: String(id) },
      body: { titel: 'Norwegen', etag },
    });
  assert.equal((await umbenennen(BEN)).status, 403);
  const umbenannt = await umbenennen(ANNA);
  assert.equal(umbenannt.status, 200);
  assert.equal((umbenannt.jsonBody as ReiseTagebuch).titel, 'Norwegen');

  const neueVersion = (umbenannt.jsonBody as ReiseTagebuch).etag;
  assert.equal(
    (
      await call(ReiseTagebuchItem, {
        login: BEN,
        method: 'DELETE',
        params: { id: String(id) },
        etag: neueVersion,
      })
    ).status,
    403
  );
  const geloescht = await call(ReiseTagebuchItem, {
    login: ANNA,
    method: 'DELETE',
    params: { id: String(id) },
    etag: neueVersion,
  });
  assert.equal(geloescht.status, 200);
  assert.equal((await lade(id, ANNA)).status, 404);
  assert.equal(blobs.size, 0);
});

dbTest('an unreachable directory is reported, not shown as nobody to invite', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  t.mock.method(taskDirectory, 'getTaskDirectoryUsers', async () => {
    throw new Error('Graph down');
  });
  const response = await call(ReisePersonen, {
    login: ANNA,
    method: 'GET',
    params: { id: String(id) },
  });
  assert.equal(response.status, 503);
});
