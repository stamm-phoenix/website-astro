import assert from 'node:assert/strict';
import * as mail from '../lib/mail';
import { dbTest } from './fixtures/database';
import { solvedAltcha, useAltcha } from './fixtures/altcha';
import {
  ReiseKommentar,
  ReiseKommentare,
  ReiseReaktionen,
} from '../endpoints/intern-reisetagebuch-reaktionen';
import { ReiseBeitrag } from '../endpoints/intern-reisetagebuch-beitraege';
import { ReiseGastItem, ReiseGastLink } from '../endpoints/intern-reisetagebuch-gaeste';
import { ReiseAnfrage } from '../endpoints/reisetagebuch';
import {
  ReiseGastKommentar,
  ReiseGastKommentarLoeschen,
  ReiseGastReaktion,
} from '../endpoints/reisetagebuch-resonanz';
import type { ReiseGastAnsicht, ReiseTagebuch } from '../lib/reisetagebuch-model';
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

function reagiere(id: number, login: string, body: unknown) {
  return call(ReiseReaktionen, { login, method: 'POST', params: { id: String(id) }, body });
}

function kommentiere(id: number, login: string, body: unknown) {
  return call(ReiseKommentare, { login, method: 'POST', params: { id: String(id) }, body });
}

dbTest('reactions toggle per person and count apart for the post and each photo', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'besucher');
  const foto = await hochladen(id);
  await beitrag(id, [foto.id]);
  const [b] = (await tagebuch(id)).beitraege;
  assert.equal((await reagiere(id, ANNA, { beitragId: b.id, emoji: '❤️' })).status, 200);
  assert.equal((await reagiere(id, BEN, { beitragId: b.id, emoji: '❤️' })).status, 200);
  await reagiere(id, BEN, { beitragId: b.id, fotoId: foto.id, emoji: '🔥' });
  // A second tap takes the own reaction back; other emojis of the same person stay apart
  await reagiere(id, ANNA, { beitragId: b.id, emoji: '👍' });
  await reagiere(id, ANNA, { beitragId: b.id, emoji: '😂' });
  await reagiere(id, ANNA, { beitragId: b.id, emoji: '👍' });

  const sicht = (await tagebuch(id)).beitraege[0].reaktionen;
  assert.deepEqual(
    sicht.map((r) => [r.fotoId, r.emoji, r.anzahl, r.ich, r.namen]),
    [
      [null, '❤️', 2, true, ['Anna Autorin', 'ben']],
      [foto.id, '🔥', 1, false, ['ben']],
      [null, '😂', 1, true, ['Anna Autorin']],
    ]
  );
  // Any single emoji, but no text
  assert.equal((await reagiere(id, ANNA, { beitragId: b.id, emoji: 'super' })).status, 400);
  assert.equal(
    (await reagiere(id, ANNA, { beitragId: b.id, fotoId: 999999, emoji: '❤️' })).status,
    404
  );
  assert.equal((await reagiere(id, CARLA, { beitragId: b.id, emoji: '❤️' })).status, 404);
});

dbTest('everyone with access comments; only the writer or an owner deletes', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'besucher');
  await einladen(id, CARLA, 'autor');
  await beitrag(id, []);
  const [b] = (await tagebuch(id)).beitraege;
  assert.equal(
    (await kommentiere(id, BEN, { beitragId: b.id, text: '  Toll!\r\n\r\n\r\n\r\nWeiter so ' }))
      .status,
    201
  );
  assert.equal((await kommentiere(id, CARLA, { beitragId: b.id, text: 'Danke' })).status, 201);
  assert.equal((await kommentiere(id, BEN, { beitragId: b.id, text: ' ' })).status, 400);
  const fuerBen = (await tagebuch(id, BEN)).beitraege[0].kommentare;
  assert.deepEqual(
    fuerBen.map((k) => [k.name, k.text, k.darfLoeschen]),
    [
      ['ben', 'Toll!\n\nWeiter so', true],
      ['carla', 'Danke', false],
    ]
  );
  const loesche = (login: string, kommentarId: number) =>
    call(ReiseKommentar, {
      login,
      method: 'DELETE',
      params: { id: String(id), kommentarId: String(kommentarId) },
    });
  assert.equal((await loesche(BEN, fuerBen[1].id)).status, 404);
  assert.equal((await loesche(ANNA, fuerBen[1].id)).status, 200);
  assert.equal((await loesche(BEN, fuerBen[0].id)).status, 200);
  assert.deepEqual((await tagebuch(id)).beitraege[0].kommentare, []);
});

dbTest('removing a photo or deleting a post takes its reactions and comments along', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  const eins = await hochladen(id);
  const zwei = await hochladen(id);
  await beitrag(id, [eins.id, zwei.id]);
  const [b] = (await tagebuch(id)).beitraege;
  await reagiere(id, ANNA, { beitragId: b.id, fotoId: zwei.id, emoji: '😂' });
  await kommentiere(id, ANNA, { beitragId: b.id, fotoId: zwei.id, text: 'Zu Foto zwei' });
  await kommentiere(id, ANNA, { beitragId: b.id, text: 'Zum Beitrag' });
  const vorher = (await tagebuch(id)).beitraege[0];
  const patch = await call(ReiseBeitrag, {
    login: ANNA,
    method: 'PATCH',
    params: { id: String(id), beitragId: String(b.id) },
    body: { datum: b.datum, titel: 'Tag', text: 'Text', fotos: [eins.id], etag: vorher.etag },
  });
  assert.equal(patch.status, 200);
  const nachher = (patch.jsonBody as ReiseTagebuch).beitraege[0];
  assert.deepEqual(nachher.reaktionen, []);
  assert.deepEqual(
    nachher.kommentare.map((k) => k.text),
    ['Zum Beitrag']
  );
  const weg = await call(ReiseBeitrag, {
    login: ANNA,
    method: 'DELETE',
    params: { id: String(id), beitragId: String(b.id) },
    etag: nachher.etag,
  });
  assert.equal(weg.status, 200);
});

dbTest(
  'guests react and comment with their link; removing them removes what they wrote',
  async (t) => {
    setup(t);
    useAltcha(t);
    t.mock.method(mail, 'sendMail', async () => undefined);
    const id = await neuesTagebuch();
    await beitrag(id, []);
    const an = await call(ReiseGastLink, {
      login: ANNA,
      method: 'PATCH',
      params: { id: String(id) },
      body: { link: 'neu', autoFreigabe: true },
    });
    const link = /#link=(.+)$/.exec((an.jsonBody as ReiseTagebuch).gastLink?.link ?? '')![1];
    await call(ReiseAnfrage, {
      login: ANNA,
      method: 'POST',
      body: { link, name: 'Oma Erika', email: 'erika@example.test', altcha: await solvedAltcha() },
    });
    const [gast] = (await tagebuch(id)).gaeste;
    const token = /#t=(.+)$/.exec(gast.link ?? '')![1];
    const [b] = (await tagebuch(id)).beitraege;

    const reaktion = await call(ReiseGastReaktion, {
      login: ANNA,
      method: 'POST',
      body: { token, beitragId: b.id, emoji: '❤️' },
    });
    assert.equal(reaktion.status, 200);
    const kommentar = await call(ReiseGastKommentar, {
      login: ANNA,
      method: 'POST',
      body: { token, beitragId: b.id, text: 'Schön!' },
    });
    const sicht = (kommentar.jsonBody as ReiseGastAnsicht).tagebuch.beitraege[0];
    assert.deepEqual(
      sicht.reaktionen.map((r) => [r.emoji, r.ich, r.namen]),
      [['❤️', true, ['Oma Erika (Gast)']]]
    );
    assert.deepEqual(
      sicht.kommentare.map((k) => [k.name, k.gast, k.text, k.darfLoeschen]),
      [['Oma Erika', true, 'Schön!', true]]
    );
    // A guest deletes only own comments
    await kommentiere(id, ANNA, { beitragId: b.id, text: 'Danke, Oma' });
    const fremd = (await tagebuch(id)).beitraege[0].kommentare[1];
    const versuch = await call(ReiseGastKommentarLoeschen, {
      login: ANNA,
      method: 'POST',
      body: { token, kommentarId: fremd.id },
    });
    assert.equal(versuch.status, 404);

    await call(ReiseGastItem, {
      login: ANNA,
      method: 'DELETE',
      params: { id: String(id), gastId: String(gast.id) },
    });
    const danach = (await tagebuch(id)).beitraege[0];
    assert.deepEqual(danach.reaktionen, []);
    assert.deepEqual(
      danach.kommentare.map((k) => k.text),
      ['Danke, Oma']
    );
  }
);

dbTest('any emoji is a reaction, at most ten different ones per person and target', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await beitrag(id, []);
  const [b] = (await tagebuch(id)).beitraege;
  const emojis = ['🏕️', '🌲', '🔥', '⛺', '🛶', '🎒', '🧭', '🌄', '🍫', '🇸🇪'];
  for (const emoji of emojis) {
    assert.equal((await reagiere(id, ANNA, { beitragId: b.id, emoji })).status, 200);
  }
  const zuViel = await reagiere(id, ANNA, { beitragId: b.id, emoji: '🦊' });
  assert.equal(zuViel.status, 400);
  assert.match(
    (zuViel.jsonBody as { fields: Record<string, string> }).fields.emoji,
    /schon 10 Emojis/
  );
  // Taking one back makes room again
  await reagiere(id, ANNA, { beitragId: b.id, emoji: '🍫' });
  assert.equal((await reagiere(id, ANNA, { beitragId: b.id, emoji: '🦊' })).status, 200);
  const sicht = (await tagebuch(id)).beitraege[0].reaktionen;
  assert.equal(sicht.length, 10);
  assert.ok(sicht.some((r) => r.emoji === '🦊' && r.ich));
});
