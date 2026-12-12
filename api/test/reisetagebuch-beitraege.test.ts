import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import {
  ReiseBeitrag,
  ReiseFotoItem,
  ReiseFotos,
  ReiseGesehen,
} from '../endpoints/intern-reisetagebuch-beitraege';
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
