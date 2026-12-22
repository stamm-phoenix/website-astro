import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type * as Tedious from 'tedious';
import { checkConnections, createDatabase, type DatabaseTarget } from '../lib/db';

/** A connection that answers every query with no rows, until its socket dies. */
class FakeConnection extends EventEmitter {
  closed = false;
  queries = 0;
  dead = false;

  connect(done: (error?: Error) => void): void {
    setImmediate(() => {
      done();
      this.emit('connect');
    });
  }
  execSql(request: Tedious.Request): void {
    this.queries++;
    const error = this.dead ? new Error('Connection lost') : null;
    const running = request as unknown as {
      callback: (error: Error | null, count: number, rows: unknown[]) => void;
    };
    setImmediate(() => running.callback(error, 0, []));
  }
  close(): void {
    this.closed = true;
    setImmediate(() => this.emit('end'));
  }
}

const TARGET = { server: 'sql.invalid', database: 'test' } as DatabaseTarget;

function pool(t: TestContext, min: number, idleTimeoutMillis = 10 * 60_000) {
  const opened: FakeConnection[] = [];
  const db = createDatabase(TARGET, {
    min,
    idleTimeoutMillis,
    connect: () => {
      const connection = new FakeConnection();
      opened.push(connection);
      return connection as unknown as Tedious.Connection;
    },
  });
  // Open connections would keep the process running after a failed test
  t.after(() => db.destroy());
  return { db, opened };
}

test('the check opens the kept connections once and uses each of them', async (t) => {
  const { db, opened } = pool(t, 2);
  await checkConnections(db, 2);
  assert.equal(opened.length, 2);
  const before = opened.map((connection) => connection.queries);
  await checkConnections(db, 2);
  assert.equal(opened.length, 2);
  opened.forEach((connection, index) => assert.ok(connection.queries > before[index]));
  await db.destroy();
  assert.deepEqual(
    opened.map((connection) => connection.closed),
    [true, true]
  );
});

test('idle connections close, except the kept ones', async (t) => {
  for (const [min, open] of [
    [0, 0],
    [2, 2],
  ]) {
    const { db, opened } = pool(t, min, 50);
    await checkConnections(db, 3);
    // The pool looks for idle connections every second
    await wait(1200);
    assert.equal(opened.filter((connection) => !connection.closed).length, open);
  }
});

test('a connection that died while idle is replaced and never answers a request', async (t) => {
  const { db, opened } = pool(t, 2);
  await checkConnections(db, 2);
  // One was closed by the server, the other lost its network without a word
  opened[0].closed = true;
  opened[1].dead = true;
  await checkConnections(db, 2);
  assert.equal(opened.length, 4);
});

test('a check that gets no connection fails instead of waiting for ever', async (t) => {
  const { db } = pool(t, 2);
  await checkConnections(db, 2);
  await db.destroy();
  await assert.rejects(checkConnections(db, 2));
});
