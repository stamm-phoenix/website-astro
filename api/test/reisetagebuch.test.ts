import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import sharp from 'sharp';
import { HttpRequest, InvocationContext, type HttpResponseInit } from '@azure/functions';
import * as blobStorage from '../lib/blob-storage';
import * as taskDirectory from '../lib/task-directory';
import { dbTest } from './fixtures/database';
import {
  ReisePerson,
  ReisePersonen,
  ReiseTagebuchItem,
  ReiseTagebuecher,
} from '../endpoints/intern-reisetagebuch';
import {
  ReiseBeitraege,
  ReiseBeitrag,
  ReiseFotoItem,
  ReiseFotos,
  ReiseGesehen,
} from '../endpoints/intern-reisetagebuch-beitraege';
import { loescheLiegengebliebeneFotos, LIEGENGEBLIEBEN_MS } from '../lib/reisetagebuch-schreiben';
import type { ReiseFoto, ReiseTagebuch, ReiseTagebuchKarte } from '../lib/reisetagebuch-model';

const ANNA = 'anna@example.test';
const BEN = 'ben@example.test';
const CARLA = 'carla@example.test';

type Handler = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;

function principal(login: string) {
  return {
    identityProvider: 'aad',
    userId: login,
    userDetails: login,
    userRoles: ['authenticated', 'team_leitende'],
    claims: [{ typ: 'name', val: login.split('@')[0] }],
  };
}

interface Call {
  login: string;
  method: string;
  params?: Record<string, string>;
  body?: unknown;
  query?: string;
  etag?: string;
}

async function call(handler: Handler, options: Call): Promise<HttpResponseInit> {
  const binary = options.body instanceof Uint8Array;
  const headers: Record<string, string> = {
    'content-type': binary ? 'image/jpeg' : 'application/json',
    'x-ms-client-principal': Buffer.from(JSON.stringify(principal(options.login))).toString(
      'base64'
    ),
  };
  if (options.etag) headers['if-match'] = options.etag;
  const context = new InvocationContext({ functionName: 'reisetagebuch-test' });
  return handler(
    new HttpRequest({
      url: `http://localhost/api/intern/reisetagebuch${options.query ?? ''}`,
      method: options.method,
      headers,
      params: options.params ?? {},
      body:
        options.body === undefined
          ? undefined
          : binary
            ? { bytes: options.body as Uint8Array }
            : { string: JSON.stringify(options.body) },
    }),
    context
  );
}

function setup(t: TestContext): Map<string, Buffer> {
  const blobs = new Map<string, Buffer>();
  t.mock.method(blobStorage, 'putBlob', async (name: string, bytes: Uint8Array) => {
    blobs.set(name, Buffer.from(bytes));
  });
  t.mock.method(blobStorage, 'getBlob', async (name: string) => blobs.get(name));
  t.mock.method(blobStorage, 'deleteBlob', async (name: string) => {
    blobs.delete(name);
  });
  t.mock.method(blobStorage, 'deleteBlobs', async (prefix: string) => {
    let count = 0;
    for (const name of [...blobs.keys()]) {
      if (name.startsWith(prefix)) {
        blobs.delete(name);
        count++;
      }
    }
    return count;
  });
  t.mock.method(taskDirectory, 'getTaskDirectoryUsers', async () => [
    { login: ANNA, name: 'Anna Autorin', givenName: 'Anna' },
  ]);
  t.mock.method(console, 'warn', () => undefined);
  return blobs;
}

async function jpeg(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2f6b3a' } })
      .jpeg()
      .toBuffer()
  );
}

async function neuesTagebuch(login = ANNA): Promise<number> {
  const response = await call(ReiseTagebuecher, {
    login,
    method: 'POST',
    body: { titel: 'Schweden' },
  });
  assert.equal(response.status, 201);
  return (response.jsonBody as { id: number }).id;
}

async function lade(id: number, login: string): Promise<HttpResponseInit> {
  return call(ReiseTagebuchItem, { login, method: 'GET', params: { id: String(id) } });
}

async function tagebuch(id: number, login = ANNA): Promise<ReiseTagebuch> {
  const response = await lade(id, login);
  assert.equal(response.status, 200);
  return response.jsonBody as ReiseTagebuch;
}

async function einladen(id: number, login: string, rolle: string, actor = ANNA) {
  return call(ReisePersonen, {
    login: actor,
    method: 'POST',
    params: { id: String(id) },
    body: { login, name: login.split('@')[0], rolle },
  });
}

async function hochladen(id: number, login = ANNA, query = ''): Promise<ReiseFoto> {
  const response = await call(ReiseFotos, {
    login,
    method: 'POST',
    params: { id: String(id) },
    body: await jpeg(),
    query: `/${id}/fotos${query}`,
  });
  assert.equal(response.status, 201, JSON.stringify(response.jsonBody));
  return response.jsonBody as ReiseFoto;
}

async function beitrag(id: number, fotos: number[], login = ANNA, datum = '2026-07-24') {
  return call(ReiseBeitraege, {
    login,
    method: 'POST',
    params: { id: String(id) },
    body: { datum, titel: 'Tag', text: 'Text', fotos },
  });
}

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
