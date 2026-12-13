import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import {
  ReiseBeitraege,
  ReiseBeitrag,
  ReiseFotoItem,
  ReiseFotos,
  ReiseGesehen,
} from '../endpoints/intern-reisetagebuch-beitraege';
import { ReiseRoute, ReiseStrecken } from '../endpoints/reisetagebuch-strecken';
import { CONFIG } from '../lib/config';
import { overrideConfig } from './fixtures/config';
import { loescheLiegengebliebeneFotos, LIEGENGEBLIEBEN_MS } from '../lib/reisetagebuch-foto-zeilen';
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
      })
    ).status,
    201
  );
  const [erster, zweiter] = (await tagebuch(id)).beitraege;
  assert.equal(
    (
      await schreibe({
        art: 'unterwegs',
        text: '',
        verkehrsmittel: 'bus',
        wegpunkte: [[55, 12]],
        nach: erster.id,
      })
    ).status,
    201
  );
  const [ort, weg, ziel] = (await tagebuch(id)).beitraege;
  assert.deepEqual([ort.id, ziel.id], [erster.id, zweiter.id]);
  assert.deepEqual([ort.land, ort.kategorie, ort.verkehrsmittel], ['DE', null, null]);
  assert.deepEqual([ziel.land, ziel.kategorie, ziel.verkehrsmittel], ['SE', 'zeltplatz', null]);
  assert.deepEqual(
    [weg.art, weg.verkehrsmittel, weg.wegpunkte, weg.lat],
    ['unterwegs', 'bus', [[55, 12]], null]
  );
  // Without Azure Maps no leg is routed; the map draws it straight
  const strecken = await call(ReiseStrecken, {
    login: ANNA,
    method: 'GET',
    params: { id: String(id) },
  });
  assert.equal(strecken.status, 200);
  assert.deepEqual((strecken.jsonBody as { strecken: unknown[] }).strecken, []);
  // Pulling a line: without Azure Maps it stays straight; a bad query is refused
  const route = (query: string) =>
    call(ReiseRoute, { login: ANNA, method: 'GET', query: `/route?${query}` });
  const gerade = await route('art=strasse&punkte=50,8;50.5,8.2;51,9');
  assert.equal(gerade.status, 200);
  assert.deepEqual(gerade.jsonBody, { punkte: null });
  assert.equal((await route('art=flug&punkte=50,8;51,9')).status, 400);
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

dbTest(
  'a post goes after the chosen post of its day; a changed post keeps its place',
  async (t) => {
    setup(t);
    const id = await neuesTagebuch();
    const neu = async (titel: string, nach?: number | null) => {
      const antwort = await call(ReiseBeitraege, {
        login: ANNA,
        method: 'POST',
        params: { id: String(id) },
        body: { datum: '2026-07-24', titel, ...(nach === undefined ? {} : { nach }) },
      });
      return (antwort.jsonBody as { id: number }).id;
    };
    const titel = async () => (await tagebuch(id)).beitraege.map((b) => b.titel);
    const a = await neu('A');
    await neu('C');
    // Between A and C, then first of the day; new posts without a choice come last
    await neu('B', a);
    await neu('Start', null);
    await neu('Ende');
    assert.deepEqual(await titel(), ['Start', 'A', 'B', 'C', 'Ende']);
    // Filling one gap again and again numbers the day anew, keeping the order
    let davor = a;
    for (let i = 0; i < 12; i++) davor = await neu(`A${i}`, a);
    assert.deepEqual((await titel()).slice(0, 3), ['Start', 'A', 'A11']);
    assert.equal((await titel()).at(-1), 'Ende');
    assert.ok(davor > 0);
    const aendern = async (titelNeu: string, body: object) => {
      const eintrag = (await tagebuch(id)).beitraege.find((b) => b.titel === titelNeu);
      assert.ok(eintrag);
      const antwort = await call(ReiseBeitrag, {
        login: ANNA,
        method: 'PATCH',
        params: { id: String(id), beitragId: String(eintrag.id) },
        body: { datum: eintrag.datum, titel: titelNeu, etag: eintrag.etag, ...body },
      });
      assert.equal(antwort.status, 200);
    };
    await aendern('C', {});
    assert.deepEqual((await titel()).slice(-2), ['C', 'Ende']);
    await aendern('Ende', { nach: null });
    assert.equal((await titel())[0], 'Ende');
    // Moved to another day without a choice: last of that day
    await aendern('Start', { datum: '2026-07-23' });
    assert.deepEqual((await tagebuch(id)).beitraege.map((b) => [b.datum, b.titel])[0], [
      '2026-07-23',
      'Start',
    ]);
  }
);
