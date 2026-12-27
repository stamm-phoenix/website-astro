import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'kysely';
import { getDb, getSqlErrorNumber } from '../lib/db';
import { merkeGesehen } from '../lib/reisetagebuch-schreiben';
import { dbTest, recordQueries } from './fixtures/database';

const leserin = { login: 'Leserin@Example.org', name: 'Leserin' };
const login = leserin.login.toLowerCase();
const db = getDb;

async function tagebuch(): Promise<number> {
  const row = await db()
    .insertInto('reise.tagebuch')
    .values({ titel: 'Reise', erstellt_von: 'autor' })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function beitraege(tagebuchId: number, anzahl: number, autor = 'autor'): Promise<number[]> {
  const rows = await db()
    .insertInto('reise.beitrag')
    .values(
      Array.from({ length: anzahl }, () => ({
        tagebuch_id: tagebuchId,
        autor,
        autor_name: autor,
        datum: '2026-07-24',
      }))
    )
    .output('inserted.id')
    .execute();
  return rows.map(({ id }) => id).sort((a, b) => a - b);
}

function gesehen() {
  return db().selectFrom('reise.gesehen').selectAll().orderBy('beitrag_id').execute();
}

dbTest('read receipts use a single statement for 1, 20, 100 or 500 IDs', async (t) => {
  const id = await tagebuch();
  const ids = await beitraege(id, 500);
  const queries = recordQueries(t);
  await merkeGesehen(id, [], leserin);
  assert.equal(queries.length, 0);
  for (const anzahl of [1, 20, 100, 500]) {
    const auswahl = ids.slice(0, anzahl);
    const start: number = queries.length;
    await merkeGesehen(id, auswahl, leserin);
    assert.equal(queries.length - start, 1);
    assert.deepEqual(
      (await gesehen()).map((row) => row.beitrag_id),
      auswahl
    );
  }
});

dbTest('read receipts skip existing, unknown, foreign and own posts', async () => {
  const id = await tagebuch();
  const [normal, coautor, alt] = await beitraege(id, 3);
  const [eigen] = await beitraege(id, 1, login);
  const [fremd] = await beitraege(await tagebuch(), 1);
  await db()
    .insertInto('reise.beitrag_autor')
    .values({ beitrag_id: coautor, login, name: leserin.name })
    .execute();
  await merkeGesehen(id, [alt], { ...leserin, name: 'Alter Name' });
  const [vorher] = await gesehen();
  await merkeGesehen(id, [normal, normal, coautor, alt, eigen, fremd, 2147483647], leserin);
  const rows = await gesehen();
  assert.deepEqual(
    rows.map((row) => row.beitrag_id),
    [normal, alt]
  );
  assert.equal(rows[0].login, login);
  assert.equal(rows[0].name, leserin.name);
  assert.deepEqual(rows[1], vorher);
});

dbTest('concurrent tabs persist the union of overlapping batches', async () => {
  const id = await tagebuch();
  const ids = await beitraege(id, 500);
  await Promise.all([
    merkeGesehen(id, ids.slice(0, 400), leserin),
    merkeGesehen(id, ids.slice(100).reverse(), leserin),
    merkeGesehen(id, ids.slice(50, 450), leserin),
  ]);
  assert.deepEqual(
    (await gesehen()).map((row) => row.beitrag_id),
    ids
  );
});

dbTest('a competing insert rolls back and retries the remaining receipts', async (t) => {
  const id = await tagebuch();
  const [normal, konflikt] = await beitraege(id, 2);
  const executor = db().getExecutor();
  const execute = executor.executeQuery.bind(executor);
  let duplicates = 0;
  t.mock.method(executor, 'executeQuery', async (...args: Parameters<typeof execute>) => {
    try {
      return await execute(...args);
    } catch (error: unknown) {
      if (getSqlErrorNumber(error) === 2627) duplicates++;
      throw error;
    }
  });

  // Keep the competing row uncommitted until the other connection tries to write it.
  let pending: Promise<void> | undefined;
  try {
    await db()
      .transaction()
      .execute(async (trx) => {
        await trx
          .insertInto('reise.gesehen')
          .values({ beitrag_id: konflikt, login, name: 'Anderer Tab' })
          .execute();
        const session = await sql<{ id: number }>`select @@spid as id`.execute(trx);
        pending = merkeGesehen(id, [normal, konflikt], leserin);
        // Observe rejection immediately. The assertion below still awaits the original promise.
        void pending.catch(() => {});
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const blocked = await sql`
          select 1 from sys.dm_exec_requests where blocking_session_id = ${session.rows[0].id}
        `.execute(trx);
          if (blocked.rows.length > 0) return;
          await sleep(20);
        }
        assert.fail('The second connection never waited for the competing write');
      });
  } finally {
    await pending;
  }
  assert.equal(duplicates, 1);
  assert.deepEqual(
    (await gesehen()).map((row) => [row.beitrag_id, row.name]),
    [
      [normal, leserin.name],
      [konflikt, 'Anderer Tab'],
    ]
  );
});

dbTest('an unrelated SQL error rejects the whole batch and a later request can retry', async () => {
  const id = await tagebuch();
  const ids = await beitraege(id, 2);
  await sql`
    alter table reise.gesehen add constraint ck_reise_gesehen_test
    check (beitrag_id <> ${sql.lit(ids[1])})
  `.execute(db());
  try {
    await assert.rejects(
      merkeGesehen(id, ids, leserin),
      (error) => getSqlErrorNumber(error) === 547
    );
    assert.deepEqual(await gesehen(), []);
  } finally {
    await sql`alter table reise.gesehen drop constraint ck_reise_gesehen_test`.execute(db());
  }
  await merkeGesehen(id, ids, leserin);
  assert.deepEqual(
    (await gesehen()).map((row) => row.beitrag_id),
    ids
  );
});
