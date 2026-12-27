import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { sql } from 'kysely';
import { getDb, toVersion, VersionConflictError } from '../lib/db';
import { gerichtAnlegen } from '../lib/essen-gericht';
import {
  gerichtZutatAendern,
  gerichtZutatAnlegen,
  gerichtZutatLoeschen,
  gerichtZutatenSammeln,
} from '../lib/essen-gericht-zeilen';
import { MAX_ZEILEN_PRO_GERICHT } from '../lib/essen-gerichte-model';
import type { GerichtZutatInput } from '../lib/essen-gerichte-model';
import { ladeZugang } from '../lib/essen-zugang';
import { ValidationError } from '../lib/validation/errors';
import { dbTest } from './fixtures/database';
import { anlegen, captureMails } from './fixtures/essensplanung';

async function rezept(t: TestContext) {
  const { token } = await anlegen(t, captureMails(t));
  const zugang = await ladeZugang(token);
  const gerichtId = await gerichtAnlegen(zugang, { name: 'Suppe', personen: 10 });
  const { id } = await getDb()
    .selectFrom('essen.zutat')
    .select('id')
    .where('name', '=', 'H-Milch')
    .executeTakeFirstOrThrow();
  const input: GerichtZutatInput = {
    zutat: { zutatId: id },
    menge: null,
    einheit: null,
    fest: false,
    fuerAlles: true,
    fuerVegetarisch: true,
    fuerVegan: true,
    ohne: [],
    nur: [],
    hinweis: '',
  };
  const zeilen = () =>
    getDb()
      .selectFrom('essen.gericht_zutat')
      .select(['id', 'position', 'version', 'hinweis'])
      .where('gericht_id', '=', gerichtId)
      .orderBy('position')
      .orderBy('id')
      .execute();
  return { zugang, gerichtId, input, zeilen };
}

dbTest('inserting and deleting in the middle keeps the other rowversions intact', async (t) => {
  const { zugang, gerichtId, input, zeilen } = await rezept(t);
  await gerichtZutatenSammeln(zugang, gerichtId, [input, input]);
  const [erste, letzte] = await zeilen();

  await gerichtZutatAnlegen(zugang, gerichtId, { ...input, hinweis: 'Mitte' }, 2);
  const nachEinfügen = await zeilen();
  const mitte = nachEinfügen[1];
  assert.deepEqual(
    nachEinfügen.map((zeile) => zeile.position),
    [1, 2, 3]
  );
  assert.equal(mitte.hinweis, 'Mitte');
  assert.deepEqual(nachEinfügen[0], erste);
  assert.equal(nachEinfügen[2].id, letzte.id);
  assert.notDeepEqual(nachEinfügen[2].version, letzte.version);

  await gerichtZutatAendern(zugang, mitte.id, { ...input, position: 2 }, toVersion(mitte.version));
  const nachAenderung = await zeilen();
  assert.deepEqual(nachAenderung[0], nachEinfügen[0]);
  assert.deepEqual(nachAenderung[2], nachEinfügen[2]);
  assert.equal(nachAenderung[1].position, 2);

  await gerichtZutatLoeschen(zugang, mitte.id, toVersion(nachAenderung[1].version));
  const nachLoeschen = await zeilen();
  assert.deepEqual(
    nachLoeschen.map(({ id, position }) => [id, position]),
    [
      [erste.id, 1],
      [letzte.id, 2],
    ]
  );
  assert.deepEqual(nachLoeschen[0], erste);
  assert.notDeepEqual(nachLoeschen[1].version, nachEinfügen[2].version);
});

dbTest(
  'moving the last of 60 lines to the front shifts every row and invalidates old versions',
  async (t) => {
    const { zugang, gerichtId, input, zeilen } = await rezept(t);
    await gerichtZutatenSammeln(
      zugang,
      gerichtId,
      Array.from({ length: MAX_ZEILEN_PRO_GERICHT }, () => input)
    );
    const vorher = await zeilen();
    const letzte = vorher.at(-1)!;
    await gerichtZutatAendern(
      zugang,
      letzte.id,
      { ...input, position: 1 },
      toVersion(letzte.version)
    );
    const verschoben = await zeilen();
    const erwartet = [letzte, ...vorher.slice(0, -1)];
    assert.deepEqual(
      verschoben.map(({ id, position }) => [id, position]),
      erwartet.map(({ id }, index) => [id, index + 1])
    );
    verschoben.forEach(({ version }, index) =>
      assert.notDeepEqual(version, erwartet[index].version)
    );
    await assert.rejects(gerichtZutatAnlegen(zugang, gerichtId, input, 1), ValidationError);
    await assert.rejects(
      gerichtZutatAendern(
        zugang,
        vorher[0].id,
        { ...input, position: 1 },
        toVersion(vorher[0].version)
      ),
      VersionConflictError
    );
    assert.deepEqual(await zeilen(), verschoben);
  }
);

dbTest(
  'a failed position update also rolls back the insert and the planning counter',
  async (t) => {
    const { zugang, gerichtId, input, zeilen } = await rezept(t);
    await gerichtZutatenSammeln(zugang, gerichtId, [{ ...input, hinweis: 'Vorne' }, input]);
    await sql`
    ALTER TABLE essen.gericht_zutat ADD CONSTRAINT ck_test_gericht_zutat_position
    CHECK (hinweis <> N'Vorne' OR position = 1)`.execute(getDb());
    const stand = () =>
      getDb()
        .selectFrom('essen.planung')
        .select('aenderung_seq')
        .where('id', '=', zugang.planungId)
        .executeTakeFirstOrThrow();
    const vorher = await zeilen();
    const standVorher = await stand();

    await assert.rejects(
      gerichtZutatAnlegen(zugang, gerichtId, input, 1),
      /ck_test_gericht_zutat_position/
    );
    assert.deepEqual(await zeilen(), vorher);
    assert.deepEqual(await stand(), standVorher);
  }
);
