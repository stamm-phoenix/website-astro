import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import * as mail from '../lib/mail';
import { dbTest } from './fixtures/database';
import { solvedAltcha, useAltcha } from './fixtures/altcha';
import { ReiseGastItem, ReiseGastLink } from '../endpoints/intern-reisetagebuch-gaeste';
import {
  ReiseAnfrage,
  ReiseAnsehen,
  ReiseGastFoto,
  ReiseGastGesehen,
  ReiseLink,
} from '../endpoints/reisetagebuch';
import type { ReiseGastAnsicht, ReiseTagebuch } from '../lib/reisetagebuch-model';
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

interface Mail {
  to: string | readonly string[];
  subject: string;
  html: string;
}

function mails(t: TestContext): Mail[] {
  const sent: Mail[] = [];
  t.mock.method(
    mail,
    'sendMail',
    async (to: string | readonly string[], subject: string, html: string) => {
      sent.push({ to, subject, html });
    }
  );
  return sent;
}

/** The secret of a link as it stands after `#link=` or `#t=`. */
function geheimnis(link: string | null | undefined): string {
  const match = /#(?:link|t)=([A-Za-z0-9_-]{43})$/.exec(link ?? '');
  assert.ok(match, `no secret in ${link}`);
  return match[1];
}

async function linkAn(id: number, body: unknown, login = ANNA) {
  return call(ReiseGastLink, { login, method: 'PATCH', params: { id: String(id) }, body });
}

async function anfrage(link: string, email: string, name = 'Oma Erika') {
  return call(ReiseAnfrage, {
    login: ANNA,
    method: 'POST',
    body: { link, name, email, altcha: await solvedAltcha() },
  });
}

async function ansehen(token: string) {
  return call(ReiseAnsehen, { login: ANNA, method: 'POST', body: { token } });
}

dbTest('owners switch the guest link on and off; others may not', async (t) => {
  setup(t);
  const id = await neuesTagebuch();
  await einladen(id, BEN, 'autor');
  assert.equal((await linkAn(id, { link: 'neu' }, BEN)).status, 403);
  const an = await linkAn(id, { link: 'neu' });
  assert.equal(an.status, 200);
  const link = geheimnis((an.jsonBody as ReiseTagebuch).gastLink?.link);
  const titel = await call(ReiseLink, { login: ANNA, method: 'POST', body: { link } });
  assert.deepEqual(titel.jsonBody, { titel: 'Schweden' });
  // Members who do not manage the diary never see the link
  assert.equal((await tagebuch(id, BEN)).gastLink, undefined);
  await linkAn(id, { link: 'aus' });
  assert.equal(
    (await call(ReiseLink, { login: ANNA, method: 'POST', body: { link } })).status,
    404
  );
});

dbTest(
  'a request waits for an owner, who approves it; the guest reads with the link',
  async (t) => {
    setup(t);
    useAltcha(t);
    const gesendet = mails(t);
    const id = await neuesTagebuch();
    await einladen(id, BEN, 'besucher');
    const foto = await hochladen(id, ANNA, '?aufgenommen=2026-07-24T10:00:00&lat=59.3&lon=18.1');
    await beitrag(id, [foto.id]);
    const link = geheimnis(
      ((await linkAn(id, { link: 'neu' })).jsonBody as ReiseTagebuch).gastLink?.link
    );

    const antwort = await anfrage(link, ' Erika@Example.TEST ');
    assert.deepEqual(antwort.jsonBody, { status: 'angefragt', mailGesendet: true });
    assert.equal(gesendet.length, 1);
    assert.deepEqual(gesendet[0].to, [ANNA]);
    assert.match(gesendet[0].subject, /Anfrage/);

    const [gast] = (await tagebuch(id)).gaeste;
    assert.equal(gast.status, 'angefragt');
    assert.equal(gast.email, 'erika@example.test');
    const token = geheimnis(gast.link);
    assert.equal((await ansehen(token)).status, 404);

    const frei = await call(ReiseGastItem, {
      login: ANNA,
      method: 'POST',
      params: { id: String(id), gastId: String(gast.id) },
      body: { aktion: 'freigeben' },
    });
    assert.equal(frei.status, 200);
    assert.equal((frei.jsonBody as { mailGesendet: boolean }).mailGesendet, true);
    assert.equal(gesendet[1].to, 'erika@example.test');
    assert.ok(gesendet[1].html.includes(`/reisetagebuch#t=${token}`));

    const ansicht = (await ansehen(token)).jsonBody as ReiseGastAnsicht;
    assert.equal(ansicht.name, 'Oma Erika');
    assert.equal(ansicht.tagebuch.rolle, 'besucher');
    assert.equal(ansicht.tagebuch.gastLink, undefined);
    assert.deepEqual(
      ansicht.tagebuch.personen.map((p) => p.login),
      ['']
    );
    // No camera data for guests
    assert.deepEqual(
      ansicht.tagebuch.beitraege[0].fotos.map((f) => [f.aufgenommenAm, f.lat, f.lon]),
      [[null, null, null]]
    );
    // Logins are addresses: guests see only names
    assert.deepEqual(
      ansicht.tagebuch.beitraege.map((b) => [b.autor, b.autorName, b.autoren]),
      [['', 'Anna Autorin', [{ login: '', name: 'Anna Autorin' }]]]
    );
    // Guests see who writes, but not who else reads: no readers, no other guests
    assert.deepEqual(
      ansicht.tagebuch.personen.map((p) => p.rolle),
      ['besitzer']
    );
    assert.deepEqual(ansicht.tagebuch.gaeste, []);
    const bild = (g: string) =>
      call(ReiseGastFoto, {
        login: ANNA,
        method: 'GET',
        params: { fotoId: String(foto.id) },
        query: `/x?groesse=klein&g=${g}`,
      });
    assert.equal((await bild(ansicht.bild)).status, 200);
    assert.equal((await bild('x'.repeat(43))).status, 404);
    // Guests never get the original with its camera data
    const original = await call(ReiseGastFoto, {
      login: ANNA,
      method: 'GET',
      params: { fotoId: String(foto.id) },
      query: `/x?groesse=original&download=1&g=${ansicht.bild}`,
    });
    const headers = original.headers as Record<string, string>;
    assert.equal(headers['Content-Type'], 'image/webp');
    assert.equal(headers['Content-Disposition'], undefined);

    // Asking again with access gives the same answer as any request and sends the link again
    gesendet.length = 0;
    assert.deepEqual((await anfrage(link, 'erika@example.test')).jsonBody, {
      status: 'angefragt',
      mailGesendet: true,
    });
    assert.equal(gesendet.length, 1);
    assert.equal(gesendet[0].to, 'erika@example.test');
  }
);

dbTest(
  'with automatic approval the link comes at once, also for waiting requests; resending is limited',
  async (t) => {
    setup(t);
    useAltcha(t);
    const gesendet = mails(t);
    const id = await neuesTagebuch();
    const link = geheimnis(
      ((await linkAn(id, { link: 'neu' })).jsonBody as ReiseTagebuch).gastLink?.link
    );
    // Waits for an owner; switching automatic approval on lets the next try in
    await anfrage(link, 'oma@example.test', 'Oma');
    const an = await linkAn(id, { autoFreigabe: true });
    assert.equal((an.jsonBody as ReiseTagebuch).gastLink?.autoFreigabe, true);
    gesendet.length = 0;
    assert.deepEqual((await anfrage(link, 'oma@example.test', 'Oma')).jsonBody, {
      status: 'freigegeben',
      mailGesendet: true,
    });
    assert.equal(gesendet.length, 1);
    assert.equal(gesendet[0].to, 'oma@example.test');
    gesendet.length = 0;

    assert.deepEqual((await anfrage(link, 'opa@example.test')).jsonBody, {
      status: 'freigegeben',
      mailGesendet: true,
    });
    assert.deepEqual((await anfrage(link, 'opa@example.test', 'Opa')).jsonBody, {
      status: 'freigegeben',
      mailGesendet: true,
    });
    // The second request within ten minutes sends nothing again
    assert.equal(gesendet.length, 1);
    assert.equal(gesendet[0].to, 'opa@example.test');
    assert.deepEqual(
      (await tagebuch(id)).gaeste.map((g) => [g.email, g.status]),
      [
        ['oma@example.test', 'freigegeben'],
        ['opa@example.test', 'freigegeben'],
      ]
    );
  }
);

dbTest('a removed guest loses access; what guests saw is shown to the writers', async (t) => {
  setup(t);
  useAltcha(t);
  mails(t);
  const id = await neuesTagebuch();
  await beitrag(id, []);
  const link = geheimnis(
    ((await linkAn(id, { link: 'neu', autoFreigabe: true })).jsonBody as ReiseTagebuch).gastLink
      ?.link
  );
  await anfrage(link, 'opa@example.test', 'Opa Kurt');
  const [gast] = (await tagebuch(id)).gaeste;
  const token = geheimnis(gast.link);
  const { tagebuch: sicht } = (await ansehen(token)).jsonBody as ReiseGastAnsicht;
  const gesehen = await call(ReiseGastGesehen, {
    login: ANNA,
    method: 'POST',
    body: { token, beitraege: [sicht.beitraege[0].id] },
  });
  assert.equal(gesehen.status, 204);
  assert.deepEqual(
    (await tagebuch(id)).beitraege[0].gesehen?.map((g) => g.name),
    // Guests choose their names, so they are marked
    ['Opa Kurt (Gast)']
  );

  const weg = await call(ReiseGastItem, {
    login: ANNA,
    method: 'DELETE',
    params: { id: String(id), gastId: String(gast.id) },
  });
  assert.equal(weg.status, 200);
  assert.equal((await ansehen(token)).status, 404);
  // What the guest saw goes with the guest
  assert.deepEqual((await tagebuch(id)).beitraege[0].gesehen, []);
});

dbTest('an invalid address is answered with a field error and stores nothing', async (t) => {
  setup(t);
  useAltcha(t);
  mails(t);
  const id = await neuesTagebuch();
  const link = geheimnis(
    ((await linkAn(id, { link: 'neu' })).jsonBody as ReiseTagebuch).gastLink?.link
  );
  const antwort = await anfrage(link, 'keine-adresse');
  assert.equal(antwort.status, 400);
  assert.equal(
    (antwort.jsonBody as { fields: Record<string, string> }).fields.email,
    'Bitte gib eine gültige E-Mail-Adresse ein.'
  );
  assert.deepEqual((await tagebuch(id)).gaeste, []);
});

dbTest('after a failed link mail, asking again sends the link at once', async (t) => {
  setup(t);
  useAltcha(t);
  const id = await neuesTagebuch();
  const link = geheimnis(
    ((await linkAn(id, { link: 'neu', autoFreigabe: true })).jsonBody as ReiseTagebuch).gastLink
      ?.link
  );
  let versuche = 0;
  t.mock.method(mail, 'sendMail', async () => {
    versuche++;
    if (versuche === 1) throw new Error('Graph down');
  });
  assert.deepEqual((await anfrage(link, 'opa@example.test')).jsonBody, {
    status: 'freigegeben',
    mailGesendet: false,
  });
  assert.deepEqual((await anfrage(link, 'opa@example.test')).jsonBody, {
    status: 'freigegeben',
    mailGesendet: true,
  });
  assert.equal(versuche, 2);
});
