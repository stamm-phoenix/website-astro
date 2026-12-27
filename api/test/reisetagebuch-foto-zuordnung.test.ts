import assert from 'node:assert/strict';
import { getDb } from '../lib/db';
import { REISE_FOTOS_PRO_BEITRAG } from '../lib/reisetagebuch-model';
import { erstelleReiseBeitrag } from '../lib/reisetagebuch-schreiben';
import { ReiseBeitrag } from '../endpoints/intern-reisetagebuch-beitraege';
import { dbTest } from './fixtures/database';
import {
  ANNA,
  BEN,
  beitrag,
  call,
  einladen,
  hochladen,
  neuesTagebuch,
  setup,
  tagebuch,
} from './fixtures/reisetagebuch';

dbTest('photo assignment rolls back a whole edit for each invalid photo', async (t) => {
  const blobs = setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  const behalten = await hochladen(id, BEN);
  assert.equal((await beitrag(id, [behalten.id], BEN)).status, 201);
  const [eintrag] = (await tagebuch(id)).beitraege;
  const entfernen = await hochladen(id);
  const neu = await hochladen(id);
  const fremd = await hochladen(id, BEN);
  const andererBeitrag = await hochladen(id);
  assert.equal((await beitrag(id, [andererBeitrag.id])).status, 201);
  const anderesTagebuch = await hochladen(await neuesTagebuch());
  const patch = (fotos: number[], etag: string) =>
    call(ReiseBeitrag, {
      login: ANNA,
      method: 'PATCH',
      params: { id: String(id), beitragId: String(eintrag.id) },
      body: { datum: eintrag.datum, text: 'Geändert', fotos, etag },
    });
  assert.equal((await patch([entfernen.id, behalten.id], eintrag.etag)).status, 200);
  const vorher = (await tagebuch(id)).beitraege.find((post) => post.id === eintrag.id);
  assert.ok(vorher);
  const fotoZeilen = () =>
    getDb()
      .selectFrom('reise.foto')
      .select(['id', 'beitrag_id', 'position'])
      .orderBy('id')
      .execute();
  const vorherFotos = await fotoZeilen();

  for (const ungueltig of [fremd.id, andererBeitrag.id, anderesTagebuch.id, 2 ** 31, 2147483647]) {
    const response = await patch([behalten.id, neu.id, ungueltig], vorher.etag);
    assert.equal(response.status, 400, JSON.stringify(response.jsonBody));
    assert.deepEqual(await fotoZeilen(), vorherFotos);
    const unveraendert = (await tagebuch(id)).beitraege.find((post) => post.id === eintrag.id);
    assert.equal(unveraendert?.etag, vorher.etag);
    assert.equal(unveraendert.text, vorher.text);
    assert.equal(blobs.size, 18);
  }

  assert.equal((await patch([neu.id, behalten.id], vorher.etag)).status, 200);
  const geaendert = (await tagebuch(id)).beitraege.find((post) => post.id === eintrag.id);
  assert.ok(geaendert);
  assert.deepEqual(
    geaendert.fotos.map((foto) => foto.id),
    [neu.id, behalten.id]
  );
  assert.equal((await patch([], geaendert.etag)).status, 200);
  assert.equal(
    (await tagebuch(id)).beitraege.find((post) => post.id === eintrag.id)?.fotos.length,
    0
  );
});

dbTest(
  'photo assignment accepts the full limit and retains the last position of an internal duplicate',
  async (t) => {
    setup(t);
    const tagebuchId = await neuesTagebuch();
    const fotos = await getDb()
      .insertInto('reise.foto')
      .values(
        Array.from({ length: REISE_FOTOS_PRO_BEITRAG }, (_, index) => ({
          tagebuch_id: tagebuchId,
          datei: `test-${tagebuchId}-${index}`,
          original_typ: 'jpg',
          bytes: 1,
          breite: 1,
          hoehe: 1,
          hochgeladen_von: ANNA,
        }))
      )
      .output('inserted.id')
      .execute();
    const ids = fotos.map((foto) => foto.id).sort((a, b) => b - a);
    const doppelt = await beitrag(tagebuchId, [ids[0], ids[0]]);
    assert.equal(doppelt.status, 400);
    assert.equal((await beitrag(tagebuchId, ids)).status, 201);
    assert.deepEqual(
      (await tagebuch(tagebuchId)).beitraege[0].fotos.map((foto) => foto.id),
      ids
    );

    const eins = await hochladen(tagebuchId);
    const zwei = await hochladen(tagebuchId);
    const id = await erstelleReiseBeitrag(
      tagebuchId,
      {
        art: 'ort',
        datum: '2026-07-26',
        titel: 'Tag',
        text: '',
        ort: '',
        lat: null,
        lon: null,
        land: null,
        kategorie: null,
        verkehrsmittel: null,
        wegpunkte: [],
        fotos: [eins.id, zwei.id, eins.id],
      },
      { login: ANNA.toUpperCase(), name: 'Anna' }
    );
    const positionen = await getDb()
      .selectFrom('reise.foto')
      .select(['id', 'position'])
      .where('beitrag_id', '=', id)
      .orderBy('position')
      .execute();
    assert.deepEqual(positionen, [
      { id: zwei.id, position: 1 },
      { id: eins.id, position: 2 },
    ]);
  }
);
