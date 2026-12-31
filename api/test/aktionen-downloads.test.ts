import assert from 'node:assert/strict';
import test from 'node:test';
import { DummyDriver, Kysely, MssqlAdapter, MssqlIntrospector, MssqlQueryCompiler } from 'kysely';
import type { CompiledQuery, DatabaseConnection } from 'kysely';
import * as db from '../lib/db';
import type { Database } from '../lib/db-schema';
import { getPublicDownloads } from '../lib/downloads-public';

test('Aktionsunterlagen fetch only their download metadata in one query', async (t) => {
  const date = new Date('2027-01-02T03:04:05Z');
  const row = {
    file_name: 'Anmeldung.pdf',
    file_key: 'key',
    size: '10',
    mime_type: 'application/pdf',
    has_preview: true,
    category: 'Allgemein',
    created_at: date,
    created_by: 'test',
    updated_at: date,
    updated_by: 'test',
    version: Buffer.alloc(8),
  };
  const library = ['B', 'a', ...Array.from({ length: 1_000 }, (_, i) => `other-${i}`)].map(
    (id) => ({ ...row, id })
  );
  const rowsRead: number[] = [];
  const connection: DatabaseConnection = {
    async executeQuery<R>(query: CompiledQuery) {
      assert.match(query.sql, /from "content"\."download"/i);
      let matches = library;
      if (/\bwhere\b/i.test(query.sql)) {
        assert.match(query.sql, /where "id" in \(\s*select .* from openjson\(@1\)/i);
        assert.deepEqual(query.parameters, ['["a","missing","B","b"]']);
        const ids: string[] = JSON.parse(String(query.parameters[0]));
        matches = library.filter(({ id }) => ids.includes(id));
      }
      rowsRead.push(matches.length);
      return { rows: matches as R[] };
    },
    streamQuery() {
      assert.fail('Unexpected streaming query');
    },
  };
  const driver = new DummyDriver();
  t.mock.method(driver, 'acquireConnection', async () => connection);
  const database = new Kysely<Database>({
    dialect: {
      createAdapter: () => new MssqlAdapter(),
      createDriver: () => driver,
      createIntrospector: (instance) => new MssqlIntrospector(instance),
      createQueryCompiler: () => new MssqlQueryCompiler(),
    },
  });
  t.after(() => database.destroy());
  t.mock.method(db, 'getDb', () => database);

  const files = await getPublicDownloads(['a', 'missing', 'B', 'b', 'a']);
  assert.deepEqual(
    files.map((file) => file.id),
    ['a', 'B']
  );
  assert.deepEqual(files[0], {
    id: 'a',
    fileName: 'Anmeldung.pdf',
    size: 10,
    mimeType: 'application/pdf',
    hasPreview: true,
    category: 'Allgemein',
    createdAt: '2027-01-02T03:04:05.000Z',
    lastModifiedAt: '2027-01-02T03:04:05.000Z',
  });
  assert.deepEqual(rowsRead, [2]);
  assert.deepEqual(await getPublicDownloads([]), []);
  assert.equal(rowsRead.length, 1);
});
