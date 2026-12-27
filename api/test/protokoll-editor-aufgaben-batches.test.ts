import assert from 'node:assert/strict';
import { getDb, inTransaction } from '../lib/db';
import { createProtokollTasks } from '../lib/protokoll-editor-aufgaben';
import { neuerInhalt, neuerPunkt } from '../lib/protokoll-editor-inhalt';
import type { ProtokollAufgabe, ProtokollInhalt } from '../lib/protokoll-editor-model';
import { dbTest } from './fixtures/database';

const ACTOR = 'test@example.test';

function protokollMitAufgaben(anzahl: number): ProtokollInhalt {
  let id = 0;
  const inhalt = neuerInhalt(() => `standard-${++id}`);
  const aufgaben: ProtokollAufgabe[] = Array.from({ length: anzahl }, (_, index) => ({
    id: `aufgabe-${anzahl - index}`,
    titel: `Aufgabe ${index + 1}`,
    zustaendig: [],
    faellig: '',
  }));
  inhalt.punkte = [];
  for (let offset = 0; offset < anzahl; offset += 25) {
    const nummer = inhalt.punkte.length + 1;
    inhalt.punkte.push({
      ...neuerPunkt(`punkt-${nummer}`, `Punkt ${nummer}`),
      aufgaben: aufgaben.slice(offset, offset + 25),
    });
  }
  return inhalt;
}

async function insertProtokoll(inhalt: ProtokollInhalt): Promise<number> {
  const row = await getDb()
    .insertInto('protokoll.protokoll')
    .values({
      title: 'Leitendenrunde',
      meeting_date: '2026-12-01',
      content: JSON.stringify(inhalt),
      created_by: ACTOR,
      updated_by: ACTOR,
    })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  return row.id;
}

dbTest(
  'approval batches keep minutes order, project links and the first task for each ID',
  async (t) => {
    const db = getDb();
    const project = await db
      .insertInto('organisation.project')
      .values({ title: 'Fahrt', campflow_id: '', updated_by: ACTOR })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    const inhalt = protokollMitAufgaben(205);
    const aufgaben = inhalt.punkte.flatMap((punkt) => punkt.aufgaben);
    inhalt.punkte[0].projekt = { id: project.id + 1, titel: 'Gelöscht' };
    inhalt.punkte[1].projekt = { id: project.id, titel: 'Fahrt' };
    const sub = neuerPunkt('sub', 'Unterpunkt');
    const first = aufgaben[0];
    const existing = aufgaben[1];
    const assigned = aufgaben[50];
    sub.aufgaben = [assigned];
    inhalt.punkte[1].unterpunkte = [sub];
    inhalt.punkte[2].aufgaben.shift();
    inhalt.punkte.at(-1)?.aufgaben.push({ ...first, titel: 'Späteres Duplikat' });
    const id = await insertProtokoll(inhalt);
    await db
      .insertInto('organisation.task')
      .values({
        title: 'Schon vorhanden',
        description: '',
        assignee: '',
        state: 'erledigt',
        protokoll_id: id,
        protokoll_aufgabe: existing.id,
        updated_by: ACTOR,
      })
      .execute();

    const batchParameters: number[] = [];
    const projectLocks: unknown[] = [];
    const count = await inTransaction((trx) => {
      const executor = trx.getExecutor();
      const execute = executor.executeQuery.bind(executor);
      t.mock.method(executor, 'executeQuery', (query: Parameters<typeof execute>[0]) => {
        if (query.sql.includes('insert into "organisation"."task"')) {
          batchParameters.push(query.parameters.length);
        }
        if (query.sql.includes('sp_getapplock')) projectLocks.push(query.parameters[0]);
        return execute(query);
      });
      return createProtokollTasks(trx, id, inhalt, ACTOR);
    });
    assert.equal(count, 204);
    assert.deepEqual(batchParameters, [1200, 1200, 48]);
    assert.deepEqual(projectLocks, [
      `task-project:${project.id}`,
      `task-project:${project.id + 1}`,
    ]);
    assert.equal(await inTransaction((trx) => createProtokollTasks(trx, id, inhalt, ACTOR)), 0);

    const rows = await db
      .selectFrom('organisation.task')
      .selectAll()
      .where('protokoll_id', '=', id)
      .orderBy('id')
      .execute();
    assert.deepEqual(
      rows.map((row) => row.protokoll_aufgabe),
      [
        existing.id,
        ...aufgaben.filter((aufgabe) => aufgabe !== existing).map((aufgabe) => aufgabe.id),
      ]
    );
    assert.equal(rows[0].title, 'Schon vorhanden');
    assert.equal(rows[0].state, 'erledigt');
    assert.equal(rows[1].title, first.titel);
    assert.equal(rows[1].project_id, null);
    const assignedRow = rows.find((row) => row.protokoll_aufgabe === assigned.id);
    assert.equal(assignedRow?.project_id, project.id);
    assert.equal(assignedRow?.protokoll_punkt, '2a. Unterpunkt');
  }
);

dbTest('a SQL error in the second batch rolls back the first batch and the approval', async () => {
  const db = getDb();
  const inhalt = protokollMitAufgaben(101);
  const last = inhalt.punkte[4].aufgaben[0];
  const correctId = last.id;
  last.id = 'x'.repeat(41); // SQL limits protokoll_aufgabe to 40 characters.
  const id = await insertProtokoll(inhalt);
  const approve = () =>
    inTransaction(async (trx) => {
      await trx
        .updateTable('protokoll.protokoll')
        .set({ status: 'freigegeben' })
        .where('id', '=', id)
        .execute();
      return createProtokollTasks(trx, id, inhalt, ACTOR);
    });

  await assert.rejects(approve, /truncated/i);
  const protocol = await db
    .selectFrom('protokoll.protokoll')
    .select('status')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  assert.equal(protocol.status, 'entwurf');
  const tasks = await db.selectFrom('organisation.task').select('id').execute();
  assert.deepEqual(tasks, []);

  last.id = correctId;
  assert.equal(await approve(), 101);
});
