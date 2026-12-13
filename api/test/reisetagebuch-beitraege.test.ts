import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import {
  ReiseBeitraege,
  ReiseBeitrag,
  ReiseFotoItem,
  ReiseFotos,
  ReiseGesehen,
} from '../endpoints/intern-reisetagebuch-beitraege';
import { ReiseStrecken } from '../endpoints/reisetagebuch-strecken';
import { CONFIG } from '../lib/config';
import { overrideConfig } from './fixtures/config';
import { loescheLiegengebliebeneFotos, LIEGENGEBLIEBEN_MS } from '../lib/reisetagebuch-schreiben';
import {
  ANNA,
  BEN,
  CARLA,
  beitrag,
  call,
  einladen,
  hochladen,
  neuesTagebuch,
  setup,
  tagebuch,
} from './fixtures/reisetagebuch';

dbTest('co-authors change only their own posts; owners change all', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  await einladen(id, CARLA, 'autor');
  await beitrag(id, [], BEN);
  const [eintrag] = (await tagebuch(id)).beitraege;
  const aendern = (login: string, etag = eintrag.etag) =>
    call(ReiseBeitrag, {
      login,
      method: 'PATCH',
      params: { id: String(id), beitragId: String(eintrag.id) },
      body: { datum: '2026-07-25', text: `von ${login}`, etag },
    });
  assert.equal((await aendern(CARLA)).status, 403);
  assert.equal((await aendern(BEN)).status, 200);
  // The version changed with Ben's edit
  assert.equal((await aendern(ANNA)).status, 409);
  const neu = (await tagebuch(id)).beitraege[0];
  assert.equal(neu.text, `von ${BEN}`);
  assert.equal(
    (
      await call(ReiseBeitrag, {
        login: ANNA,
        method: 'DELETE',
        params: { id: String(id), beitragId: String(eintrag.id) },
        etag: neu.etag,
      })
    ).status,
    200
  );
  assert.equal((await tagebuch(id)).beitraege.length, 0);
});

dbTest(
  'photos: only the uploader uses or sees an unsaved photo; removed photos are deleted',
  async (t) => {
    const blobs = setup(t);
    const id = await neuesTagebuch();
    await einladen(id, BEN, 'autor');
    const erstes = await hochladen(id, ANNA, '?aufgenommen=2026-07-24T10:00:00&lat=59.3&lon=18.1');
    const zweites = await hochladen(id);
    assert.deepEqual(
      { lat: erstes.lat, lon: erstes.lon, am: erstes.aufgenommenAm },
      { lat: 59.3, lon: 18.1, am: '2026-07-24T10:00:00' }
    );
    const zeige = (login: string, fotoId: number, groesse = 'klein') =>
      call(ReiseFotoItem, {
        login,
        method: 'GET',
        params: { id: String(id), fotoId: String(fotoId) },
        query: `/${id}/fotos/${fotoId}?groesse=${groesse}`,
      });
    assert.equal((await zeige(ANNA, erstes.id)).status, 200);
    assert.equal((await zeige(BEN, erstes.id)).status, 404);
    // Ben cannot put Anna's unsaved photo on his post
    const fremd = await beitrag(id, [erstes.id], BEN);
    assert.equal(fremd.status, 400);
    assert.equal((await tagebuch(id)).beitraege.length, 0);

    assert.equal((await beitrag(id, [zweites.id, erstes.id])).status, 201);
    const [eintrag] = (await tagebuch(id)).beitraege;
    assert.deepEqual(
      eintrag.fotos.map((f) => f.id),
      [zweites.id, erstes.id]
    );
    const original = await zeige(BEN, erstes.id, 'original');
    assert.equal(original.status, 200);
    assert.equal((original.headers as Record<string, string>)['Content-Type'], 'image/jpeg');
    assert.equal(blobs.size, 6);

    const patch = await call(ReiseBeitrag, {
      login: ANNA,
      method: 'PATCH',
      params: { id: String(id), beitragId: String(eintrag.id) },
      body: {
        datum: eintrag.datum,
        titel: 'Tag',
        text: 'Text',
        fotos: [erstes.id],
        etag: eintrag.etag,
      },
    });
    assert.equal(patch.status, 200);
    assert.equal(blobs.size, 3);
    assert.equal((await zeige(ANNA, zweites.id)).status, 404);
  }
);

dbTest('photos never saved on a post are deleted after a day', async (t) => {
  const blobs = setup(t);
  const id = await neuesTagebuch();
  await hochladen(id);
  assert.equal(await loescheLiegengebliebeneFotos(id), 0);
  assert.equal(await loescheLiegengebliebeneFotos(id, Date.now() + LIEGENGEBLIEBEN_MS + 60_000), 1);
  assert.equal(blobs.size, 0);
});

dbTest('a HEIC photo is refused with a hint what to do', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  const heic = new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypheic'), 0, 0, 0, 0, 0, 0]);
  const response = await call(ReiseFotos, {
    login: ANNA,
    method: 'POST',
    params: { id: String(id) },
    body: heic,
  });
  assert.equal(response.status, 415);
  assert.match(String((response.jsonBody as { message: string }).message), /HEIC/);
});

dbTest('who has seen a post is shown to writers, without the author', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  await einladen(id, CARLA, 'besucher');
  await beitrag(id, []);
  const [eintrag] = (await tagebuch(id)).beitraege;
  for (const login of [ANNA, CARLA, CARLA]) {
    const response = await call(ReiseGesehen, {
      login,
      method: 'POST',
      params: { id: String(id) },
      body: { beitraege: [eintrag.id, 999999] },
    });
    assert.equal(response.status, 204);
  }
  const fuerBen = (await tagebuch(id, BEN)).beitraege[0];
  assert.deepEqual(
    fuerBen.gesehen?.map((g) => g.name),
    ['carla']
  );
  assert.equal((await tagebuch(id, CARLA)).beitraege[0].gesehen, undefined);
});

dbTest('a post keeps the kind of its place, the means of travel and the country', async (t) => {
  setup(t);
  overrideConfig(t, CONFIG.azureMaps, { clientId: '' });
  const id = await neuesTagebuch();
  const schreibe = (body: object) =>
    call(ReiseBeitraege, {
      login: ANNA,
      method: 'POST',
      params: { id: String(id) },
      body: { datum: '2026-07-24', text: 'Text', ...body },
    });
  assert.equal(
    (await schreibe({ ort: 'Westernohe', lat: 50.61, lon: 8.03, land: 'DE' })).status,
    201
  );
  assert.equal(
    (
      await schreibe({
        datum: '2026-07-25',
        ort: 'Uppsala',
        lat: 59.86,
        lon: 17.64,
        land: 'SE',
        kategorie: 'zeltplatz',
        verkehrsmittel: 'bus',
      })
    ).status,
    201
  );
  const [erster, zweiter] = (await tagebuch(id)).beitraege;
  assert.deepEqual([erster.land, erster.kategorie, erster.verkehrsmittel], ['DE', null, null]);
  assert.deepEqual(
    [zweiter.land, zweiter.kategorie, zweiter.verkehrsmittel],
    ['SE', 'zeltplatz', 'bus']
  );
  // Without Azure Maps no leg is routed; the map draws it straight
  const strecken = await call(ReiseStrecken, {
    login: ANNA,
    method: 'GET',
    params: { id: String(id) },
  });
  assert.equal(strecken.status, 200);
  assert.deepEqual((strecken.jsonBody as { strecken: unknown[] }).strecken, []);
  // Nobody without access learns of the diary
  assert.equal(
    (await call(ReiseStrecken, { login: BEN, method: 'GET', params: { id: String(id) } })).status,
    404
  );
});

dbTest('whoever changes a post of someone else becomes one of its authors', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  await einladen(id, CARLA, 'autor');
  await beitrag(id, [], BEN);
  const aendern = async (login: string) => {
    const [eintrag] = (await tagebuch(id)).beitraege;
    return call(ReiseBeitrag, {
      login,
      method: 'PATCH',
      params: { id: String(id), beitragId: String(eintrag.id) },
      body: { datum: '2026-07-24', text: `von ${login}`, etag: eintrag.etag },
    });
  };
  assert.equal((await aendern(ANNA)).status, 200);
  // A second change adds nobody twice
  assert.equal((await aendern(ANNA)).status, 200);
  const [eintrag] = (await tagebuch(id)).beitraege;
  assert.equal(eintrag.autor, BEN);
  assert.deepEqual(
    eintrag.autoren.map((a) => a.login),
    [BEN, ANNA]
  );
  assert.equal(eintrag.autoren[1].name, 'Anna Autorin');
  // Carla neither wrote nor changed it
  assert.equal((await aendern(CARLA)).status, 403);
  // Authors do not count as readers of the post
  const gesehen = (login: string) =>
    call(ReiseGesehen, {
      login,
      method: 'POST',
      params: { id: String(id) },
      body: { beitraege: [eintrag.id] },
    });
  await gesehen(ANNA);
  await gesehen(CARLA);
  assert.deepEqual(
    (await tagebuch(id)).beitraege[0].gesehen?.map((g) => g.name),
    ['carla']
  );
  // Read first, changed afterwards: the new author is no reader any more
  await beitrag(id, [], CARLA, '2026-07-25');
  const zweiter = (await tagebuch(id)).beitraege[1];
  await call(ReiseGesehen, {
    login: ANNA,
    method: 'POST',
    params: { id: String(id) },
    body: { beitraege: [zweiter.id] },
  });
  assert.deepEqual(
    (await tagebuch(id)).beitraege[1].gesehen?.map((g) => g.name),
    ['Anna Autorin']
  );
  const geaendert = await call(ReiseBeitrag, {
    login: ANNA,
    method: 'PATCH',
    params: { id: String(id), beitragId: String(zweiter.id) },
    body: { datum: '2026-07-25', text: 'neu', etag: zweiter.etag },
  });
  assert.equal(geaendert.status, 200);
  assert.deepEqual((await tagebuch(id)).beitraege[1].gesehen, []);
});
