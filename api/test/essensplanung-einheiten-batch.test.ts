import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { sql } from 'kysely';
import { EssensplanungZutatEinheiten } from '../endpoints/essensplanung-einheiten';
import { getDb, toVersion } from '../lib/db';
import type { EinheitenZeileInput } from '../lib/essen-einheiten-model';
import type { PlanungAnsicht } from '../lib/essen-planung-model';
import { neuesToken } from '../lib/essen-zugang';
import { dbTest } from './fixtures/database';
import { anlegen, call, captureMails, json } from './fixtures/essensplanung';

interface Zeile {
  id: number;
  version: Buffer;
}

function eingabe(stelle: EinheitenZeileInput['stelle'], row: Zeile): EinheitenZeileInput {
  return {
    stelle,
    id: row.id,
    etag: toVersion(row.version),
    menge: 12.345,
    einheit: 'Tüte',
    von: 'g',
  };
}

async function gerichtMitZeilen(
  planungId: number,
  zutatId: number,
  anzahl: number
): Promise<number> {
  const { id } = await getDb()
    .insertInto('essen.gericht')
    .values({ planung_id: planungId, name: 'Suppe', personen: 10 })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  await sql`
    INSERT INTO essen.gericht_zutat
      (gericht_id, position, planung_zutat_id, menge, einheit, fuer_alles, fuer_vegetarisch, fuer_vegan)
    SELECT ${id}, value, ${zutatId}, 1, N'g', 1, 0, 0
    FROM GENERATE_SERIES(1, ${anzahl}) AS nummern
  `.execute(getDb());
  return id;
}

function gerichtZeilen(gerichtId: number) {
  return getDb()
    .selectFrom('essen.gericht_zutat')
    .select(['id', 'version', 'menge', 'einheit'])
    .where('gericht_id', '=', gerichtId)
    .orderBy('position')
    .execute();
}

async function vorbereitung(t: TestContext, anzahl: number) {
  const { token, ansicht } = await anlegen(t, captureMails(t));
  const db = getDb();
  const salz = await db
    .selectFrom('essen.zutat')
    .select('id')
    .where('name', '=', 'Salz')
    .executeTakeFirstOrThrow();
  const { id: zutatId } = await db
    .insertInto('essen.planung_zutat')
    .values({ planung_id: ansicht.id, zutat_id: salz.id, lebensmittel: true })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  const gerichtId = await gerichtMitZeilen(ansicht.id, zutatId, anzahl);
  const senden = (zeilen: EinheitenZeileInput[], mitToken = token, ziel = zutatId) =>
    call(t, EssensplanungZutatEinheiten, 'PUT', `planung/zutaten/${ziel}/einheiten`, {
      token: mitToken,
      params: { id: String(ziel) },
      body: { zeilen },
    });
  const planStand = () =>
    db
      .selectFrom('essen.planung')
      .select('aenderung_seq')
      .where('id', '=', ansicht.id)
      .executeTakeFirstOrThrow();
  return { ansicht, zutatId, gerichtId, senden, planStand };
}

dbTest(
  'a conflict after the first batch rolls back all lines and the change counter',
  async (t) => {
    const { ansicht, zutatId, gerichtId, senden, planStand } = await vorbereitung(t, 502);
    const db = getDb();
    const gesehen = await gerichtZeilen(gerichtId);
    const zeilen = gesehen.map((row) => eingabe('gericht', row));
    await db
      .updateTable('essen.gericht_zutat')
      .set({ menge: 2 })
      .where('id', '=', zeilen[500].id)
      .execute();
    await db.deleteFrom('essen.gericht_zutat').where('id', '=', zeilen[501].id).execute();
    const ohneMenge = await db
      .insertInto('essen.zusatzbedarf')
      .values({ planung_id: ansicht.id, planung_zutat_id: zutatId, menge: null, einheit: null })
      .output(['inserted.id', 'inserted.version'])
      .executeTakeFirstOrThrow();
    const andererPlan = await db
      .insertInto('essen.planung')
      .values({ name: 'Fremder Plan' })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    const anderesGericht = await gerichtMitZeilen(andererPlan.id, zutatId, 1);
    const [fremdeZeile] = await gerichtZeilen(anderesGericht);
    const andereZutat = await db
      .insertInto('essen.planung_zutat')
      .values({
        planung_id: ansicht.id,
        zutat_id: (
          await db
            .selectFrom('essen.zutat')
            .select('id')
            .where('name', '=', 'TK-Petersilie')
            .executeTakeFirstOrThrow()
        ).id,
        lebensmittel: true,
      })
      .output('inserted.id')
      .executeTakeFirstOrThrow();

    const vorher = await gerichtZeilen(gerichtId);
    const leseToken = neuesToken();
    await db
      .updateTable('essen.planung')
      .set({ lese_token: leseToken })
      .where('id', '=', ansicht.id)
      .execute();
    const stand = await planStand();
    const erste = zeilen.slice(0, 500);
    for (const [fall, letzte] of [
      ['stale', zeilen[500]],
      ['missing', zeilen[501]],
      ['duplicate across batches', zeilen[0]],
      ['duplicate within a batch', zeilen[0]],
      ['missing amount', eingabe('zusatzbedarf', ohneMenge)],
      ['other plan', eingabe('gericht', fremdeZeile)],
    ] as const) {
      const anfrage = fall === 'duplicate within a batch' ? [letzte, ...erste] : [...erste, letzte];
      const response = await senden(anfrage);
      assert.equal(response.status, 409, `${fall}: ${JSON.stringify(response.jsonBody)}`);
      assert.deepEqual(await gerichtZeilen(gerichtId), vorher, fall);
      assert.deepEqual(await planStand(), stand, fall);
    }
    assert.equal((await senden(erste, undefined, andereZutat.id)).status, 409);
    assert.equal((await senden(erste, leseToken)).status, 403);
    assert.deepEqual(await gerichtZeilen(gerichtId), vorher);
    assert.deepEqual(await gerichtZeilen(anderesGericht), [fremdeZeile]);
    assert.deepEqual(await planStand(), stand);
  }
);

dbTest(
  '4000 conversions keep decimal amounts, Unicode units and versions across all tables',
  async (t) => {
    const { ansicht, zutatId, gerichtId, senden } = await vorbereitung(t, 3998);
    const db = getDb();
    const posten = { planung_id: ansicht.id, planung_zutat_id: zutatId, menge: 1, einheit: 'g' };
    const zusatz = await db
      .insertInto('essen.zusatzbedarf')
      .values(posten)
      .output(['inserted.id', 'inserted.version'])
      .executeTakeFirstOrThrow();
    const bestand = await db
      .insertInto('essen.bestand')
      .values(posten)
      .output(['inserted.id', 'inserted.version'])
      .executeTakeFirstOrThrow();
    const gericht = (await gerichtZeilen(gerichtId)).map((row, i) => ({
      ...eingabe('gericht', row),
      menge: i === 0 ? 1_000_000 : 12.345,
    }));
    const zeilen = [
      { ...eingabe('bestand', bestand), menge: 0.0001 },
      { ...eingabe('zusatzbedarf', zusatz), menge: 999999.9994 },
      ...gericht,
    ];
    const antwort = await senden(zeilen);
    assert.equal(antwort.status, 200, JSON.stringify(antwort.jsonBody));
    const neu = json<PlanungAnsicht>(antwort);
    const zutaten = neu.gerichte[0].zutaten;
    assert.equal(zutaten.length, gericht.length);
    for (const [i, row] of zutaten.entries()) {
      assert.equal(row.id, gericht[i].id);
      assert.equal(row.menge, gericht[i].menge);
      assert.equal(row.einheit, 'Tüte');
      assert.notEqual(row.etag, gericht[i].etag);
    }
    assert.equal(neu.aenderungen[0].aktion, 'einheiten-vereinheitlicht');
    assert.deepEqual([neu.bestand[0].menge, neu.bestand[0].einheit], [0.001, 'Tüte']);
    assert.deepEqual(
      [neu.zusatzbedarf[0].menge, neu.zusatzbedarf[0].einheit],
      [999999.999, 'Tüte']
    );
    assert.notEqual(neu.bestand[0].etag, zeilen[0].etag);
    assert.notEqual(neu.zusatzbedarf[0].etag, zeilen[1].etag);
  }
);
