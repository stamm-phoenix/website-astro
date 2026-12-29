import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { Kysely, MssqlAdapter, MssqlIntrospector, MssqlQueryCompiler } from 'kysely';
import type { DatabaseConnection, QueryResult } from 'kysely';
import * as db from '../lib/db';
import type { Database } from '../lib/db-schema';
import { getEditorLive } from '../lib/protokoll-editor-live';
import * as pruefung from '../lib/validation/protokoll-inhalt';
import { neuerInhalt } from '../lib/protokoll-editor-inhalt';

/**
 * The live check while someone saves: what happens between its statements is decided by the test.
 * Without a SQL Server; `live-endpunkte.test.ts` repeats the first case with a real transaction.
 */

const TAB_A = 'tab-a-0123456789abcdef';
const JETZT = new Date('2026-12-29T19:30:00Z');

interface Stand {
  version: number;
  titel: string;
  tab: string | null;
  punkt: string | null;
}

/** Minutes in memory: `vor` runs before the statement with that number reads, like a commit then. */
function datenbank(t: TestContext, anfang: Stand, vor: (nummer: number) => void | Promise<void>) {
  const zustand = { stand: anfang, abfragen: 0 };
  const zeile = ({ version, titel, tab, punkt }: Stand): Record<string, unknown> => ({
    id: 1,
    version: Buffer.from(version.toString(16).padStart(16, '0'), 'hex'),
    title: titel,
    meeting_date: JETZT,
    status: 'entwurf',
    content: JSON.stringify(neuerInhalt(() => randomUUID().slice(0, 8))),
    created_at: JETZT,
    created_by: 'a',
    updated_at: JETZT,
    updated_by: 'a',
    aufgaben: 0,
    sperre_login: tab && 'a@example.test',
    sperre_name: tab && 'Anna',
    sperre_token: tab,
    sperre_since: tab && JETZT,
    sperre_until: tab && new Date(JETZT.getTime() + 60_000),
    sperre_aktiver_punkt: punkt,
  });
  const connection: DatabaseConnection = {
    executeQuery: async <R>(): Promise<QueryResult<R>> => {
      await vor(++zustand.abfragen);
      return { rows: [zeile(zustand.stand) as R] };
    },
    // eslint-disable-next-line require-yield
    streamQuery: async function* () {
      throw new Error('not used');
    },
  };
  const kysely = new Kysely<Database>({
    dialect: {
      createAdapter: () => new MssqlAdapter(),
      createIntrospector: (instance) => new MssqlIntrospector(instance),
      createQueryCompiler: () => new MssqlQueryCompiler(),
      createDriver: () => ({
        init: async () => undefined,
        acquireConnection: async () => connection,
        beginTransaction: async () => undefined,
        commitTransaction: async () => undefined,
        rollbackTransaction: async () => undefined,
        releaseConnection: async () => undefined,
        destroy: async () => undefined,
      }),
    },
  });
  t.mock.method(db, 'getDb', () => kysely);
  return zustand;
}

let version = 0;
/** A version no other test used: the shared loads live longer than one test. */
const neueVersion = (): number => (version += 100);

const lies = async (token: string | null = null): Promise<[string, string | null, string]> => {
  const live = await getEditorLive(1, 'alt', token, JETZT);
  assert.ok(live?.protokoll);
  assert.deepEqual(live.protokoll.sperre, live.sperre);
  assert.equal(live.protokoll.etag, live.etag);
  return [live.protokoll.title, live.sperre?.aktiverPunkt ?? null, live.etag];
};

test('a save between the two reads never pairs its text with the older lock', async (t) => {
  const v = neueVersion();
  const zustand = datenbank(t, { version: v, titel: 'alt', tab: TAB_A, punkt: 'p1' }, (nummer) => {
    if (nummer === 2) zustand.stand = { version: v + 1, titel: 'neu', tab: TAB_A, punkt: 'p2' };
  });
  const [titel, punkt] = await lies();
  assert.deepEqual([titel, punkt], ['neu', 'p2']);
});

test('text and lock stay a pair, and the reads bounded, while someone saves all the time', async (t) => {
  const v = neueVersion();
  const zustand = datenbank(t, { version: v, titel: '0', tab: TAB_A, punkt: 'p0' }, (nummer) => {
    zustand.stand = {
      version: v + nummer,
      titel: String(nummer),
      tab: TAB_A,
      punkt: `p${nummer}`,
    };
  });
  const [titel, punkt] = await lies();
  assert.equal(punkt, `p${titel}`);
  assert.ok(zustand.abfragen <= 3, `${zustand.abfragen} Abfragen`);
});

test('a shared load that saw a lock given up since is not used', async (t) => {
  const v = neueVersion();
  const frei: Stand = { version: v, titel: 'x', tab: null, punkt: null };
  const zustand = datenbank(t, frei, (nummer) => {
    // Taken after the first reader looked, given up before the second one did
    zustand.stand = nummer === 2 ? { ...frei, tab: TAB_A, punkt: 'p1' } : frei;
  });
  await lies();
  const [, punkt] = await lies();
  assert.equal(punkt, null);
});

test('readers at the same state share one load, each with their own side of the lock', async (t) => {
  const v = neueVersion();
  const zustand = datenbank(
    t,
    { version: v, titel: 'x', tab: TAB_A, punkt: 'p1' },
    () => undefined
  );
  const pruefe = t.mock.method(pruefung, 'validateProtokollInhalt');
  const [eigen, fremd, spaeter] = await Promise.all([
    getEditorLive(1, 'alt', TAB_A, JETZT),
    getEditorLive(1, 'alt', null, JETZT),
    getEditorLive(1, 'alt', 'tab-b-0123456789abcdef', new Date(JETZT.getTime() + 60_000)),
  ]);
  assert.equal(pruefe.mock.callCount(), 1, 'the content is checked once for all');
  assert.equal(spaeter?.protokoll?.sperre?.mine, false);
  assert.deepEqual(
    [eigen, fremd, spaeter].map((live) => live?.protokoll?.sperre?.expired),
    [false, false, true]
  );
  for (const live of [eigen, fremd, spaeter])
    assert.deepEqual(live?.protokoll?.sperre, live?.sperre);
  assert.equal(eigen?.protokoll?.sperre?.mine, true);
  assert.equal(fremd?.protokoll?.sperre?.mine, false);
  assert.equal(JSON.stringify(fremd).includes(TAB_A), false, 'the token stays on the server');
  assert.equal(zustand.abfragen, 4);
});
