import assert from 'node:assert/strict';
import { sql } from 'kysely';
import { getDb, RecordNotFoundError, toVersion, VersionConflictError } from '../lib/db';
import { gerichtLoeschen } from '../lib/essen-gericht';
import type { Zugang } from '../lib/essen-zugang';
import { dbTest } from './fixtures/database';

async function planung(tage: number, mahlzeitenProTag: number): Promise<Zugang> {
  const db = getDb();
  const { id } = await db
    .insertInto('essen.planung')
    .values({ name: 'Testplanung', beitritt_token: null, lese_token: null })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('essen.tag')
    .values(
      Array.from({ length: tage }, (_, index) => ({
        planung_id: id,
        datum: new Date(Date.UTC(2027, 7, index + 1)).toISOString().slice(0, 10),
      }))
    )
    .execute();
  await sql`
    INSERT INTO essen.mahlzeit (tag_id, position, name)
    SELECT t.id, p.position, N'Testmahlzeit'
    FROM essen.tag AS t
    CROSS JOIN OPENJSON(${JSON.stringify(Array.from({ length: mahlzeitenProTag }, (_, i) => i + 1))})
      WITH (position int '$') AS p
    WHERE t.planung_id = ${id}
  `.execute(db);
  return { planungId: id, zugang: 'besitzer', mitgliedId: null, name: 'Küche' };
}

async function gerichte(zugang: Zugang) {
  const rows = await getDb()
    .insertInto('essen.gericht')
    .values(
      ['Suppe', 'Brot', 'Salat'].map((name) => ({
        name,
        personen: null,
        planung_id: zugang.planungId,
      }))
    )
    .output(['inserted.id', 'inserted.name', 'inserted.version'])
    .execute();
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

async function einplanen(mahlzeitId: number, gerichtId: number, position: number): Promise<number> {
  const { id } = await getDb()
    .insertInto('essen.einplanung')
    .values({
      mahlzeit_id: mahlzeitId,
      gericht_id: gerichtId,
      position,
      faktor: 2,
      zustaendig_mitglied_id: null,
      zustaendig_text: 'Küchenteam',
    })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  return id;
}

function einplanungen() {
  return getDb().selectFrom('essen.einplanung').selectAll().orderBy('id').execute();
}

async function etag(gerichtId: number): Promise<string> {
  const neueste = await getDb()
    .selectFrom('essen.einplanung')
    .select('version')
    .where('gericht_id', '=', gerichtId)
    .orderBy('version', 'desc')
    .top(1)
    .executeTakeFirstOrThrow();
  return toVersion(neueste.version);
}

dbTest(
  'dish deletion closes gaps in affected meals and only changes moved rowversions',
  async () => {
    const db = getDb();
    const zugang = await planung(1, 5);
    const andererZugang = await planung(1, 1);
    const [{ id: brot }, { id: salat }, { id: suppe }] = await gerichte(zugang);
    const [{ id: andereSuppe }] = await gerichte(andererZugang);
    const [
      { id: erste },
      { id: letzte },
      { id: nur },
      { id: unberuehrt },
      { id: mehrfach },
      { id: extern },
    ] = await db
      .selectFrom('essen.mahlzeit')
      .select('id')
      .orderBy('tag_id')
      .orderBy('position')
      .execute();

    await einplanen(erste, suppe, 1);
    const tie1 = await einplanen(erste, salat, 3);
    const tie2 = await einplanen(erste, brot, 3);
    await einplanen(letzte, brot, 1);
    await einplanen(letzte, suppe, 2);
    await einplanen(nur, suppe, 1);
    await einplanen(unberuehrt, brot, 4);
    await einplanen(mehrfach, suppe, 1);
    const zwischen = await einplanen(mehrfach, salat, 2);
    await einplanen(mehrfach, suppe, 3);
    const ende = await einplanen(mehrfach, brot, 4);
    await einplanen(extern, andereSuppe, 5);

    const vorher = await einplanungen();
    await gerichtLoeschen(zugang, suppe, await etag(suppe));
    const nachher = await einplanungen();
    const positionen = new Map([
      [tie1, 1],
      [tie2, 2],
      [zwischen, 1],
      [ende, 2],
    ]);
    assert.deepEqual(
      nachher.map(({ id }) => id),
      vorher.filter((e) => e.gericht_id !== suppe).map(({ id }) => id)
    );
    for (const [index, alt] of vorher.filter((e) => e.gericht_id !== suppe).entries()) {
      const { version, ...zeile } = nachher[index];
      const { version: alteVersion, ...altOhneVersion } = alt;
      const position = positionen.get(alt.id);
      assert.deepEqual(zeile, { ...altOhneVersion, position: position ?? alt.position });
      if (position === undefined) assert.deepEqual(version, alteVersion);
      else assert.notDeepEqual(version, alteVersion);
    }
    assert.equal(
      await db.selectFrom('essen.gericht').select('id').where('id', '=', suppe).executeTakeFirst(),
      undefined
    );
  }
);

dbTest('dish deletion reorders all 1200 meals of a maximum-size plan', async () => {
  const db = getDb();
  const zugang = await planung(60, 20);
  const [{ id: brot }, { id: salat }, { id: suppe }] = await gerichte(zugang);
  await sql`
    INSERT INTO essen.einplanung (mahlzeit_id, gericht_id, position)
    SELECT m.id, g.gericht_id, g.position
    FROM essen.mahlzeit AS m
    INNER JOIN essen.tag AS t ON t.id = m.tag_id
    CROSS JOIN (VALUES (${suppe}, 1), (${brot}, 2), (${salat}, 3)) AS g (gericht_id, position)
    WHERE t.planung_id = ${zugang.planungId}
  `.execute(db);

  await gerichtLoeschen(zugang, suppe, await etag(suppe));
  const rest = await db
    .selectFrom('essen.einplanung')
    .select(['gericht_id', 'position'])
    .where('gericht_id', 'in', [suppe, brot, salat])
    .groupBy(['gericht_id', 'position'])
    .select((eb) => eb.fn.countAll<number>().as('anzahl'))
    .orderBy('position')
    .execute();
  assert.deepEqual(rest, [
    { gericht_id: brot, position: 1, anzahl: 1200 },
    { gericht_id: salat, position: 2, anzahl: 1200 },
  ]);
});

dbTest(
  'rejected dish deletion and a late SQL error keep rows, versions and change counter',
  async () => {
    const db = getDb();
    const zugang = await planung(1, 1);
    const andererZugang = await planung(1, 1);
    const [{ id: brot }, , { id: suppe, version }] = await gerichte(zugang);
    const { id: mahlzeit } = await db
      .selectFrom('essen.mahlzeit as m')
      .innerJoin('essen.tag as t', 't.id', 'm.tag_id')
      .select('m.id')
      .where('t.planung_id', '=', zugang.planungId)
      .executeTakeFirstOrThrow();
    await einplanen(mahlzeit, suppe, 1);
    await einplanen(mahlzeit, brot, 2);
    const stand = await etag(suppe);
    const vorher = await einplanungen();
    const plan = db.selectFrom('essen.planung').selectAll().where('id', '=', zugang.planungId);
    const vorherPlan = await plan.executeTakeFirstOrThrow();

    await assert.rejects(gerichtLoeschen(zugang, suppe, toVersion(version)), VersionConflictError);
    await assert.rejects(gerichtLoeschen({ ...zugang, zugang: 'lesen' }, suppe, stand), {
      status: 403,
    });
    await assert.rejects(gerichtLoeschen(andererZugang, suppe, stand), RecordNotFoundError);
    assert.deepEqual(await einplanungen(), vorher);
    assert.deepEqual(await plan.executeTakeFirstOrThrow(), vorherPlan);

    await sql`
      ALTER TABLE essen.aenderung WITH NOCHECK
      ADD CONSTRAINT ck_test_gericht_loeschen CHECK (aktion <> 'gericht-geloescht')
    `.execute(db);
    try {
      await assert.rejects(gerichtLoeschen(zugang, suppe, stand), /ck_test_gericht_loeschen/);
    } finally {
      await sql`ALTER TABLE essen.aenderung DROP CONSTRAINT ck_test_gericht_loeschen`.execute(db);
    }
    assert.deepEqual(await einplanungen(), vorher);
    assert.deepEqual(await plan.executeTakeFirstOrThrow(), vorherPlan);
    const gericht = await db
      .selectFrom('essen.gericht')
      .select('version')
      .where('id', '=', suppe)
      .executeTakeFirstOrThrow();
    assert.deepEqual(gericht.version, version);
    const protokoll = db
      .selectFrom('essen.aenderung')
      .select('aktion')
      .where('planung_id', '=', zugang.planungId);
    assert.deepEqual(await protokoll.execute(), []);

    await gerichtLoeschen(zugang, suppe, stand);
    const einplanung = await db
      .selectFrom('essen.einplanung')
      .select('position')
      .where('gericht_id', '=', brot)
      .executeTakeFirstOrThrow();
    assert.equal(einplanung.position, 1);
    assert.deepEqual(await protokoll.execute(), [{ aktion: 'gericht-geloescht' }]);
  }
);
