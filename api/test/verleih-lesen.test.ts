import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import type { Selectable } from 'kysely';
import { VerleihVersand } from '../endpoints/intern-pflege-verleih';
import * as db from '../lib/db';
import type {
  VerleihPositionTable,
  VerleihTable,
  VerleihVerlaufTable,
} from '../lib/db-schema-verleih';
import * as mail from '../lib/mail';
import { getVerleih, verleihExistiert } from '../lib/verleih-lesen';
import type { VerleihVorgang } from '../lib/verleih-model';
import { dbTest, recordQueries } from './fixtures/database';

const login = 'leitung@example.test';
const loan = {
  status: 'ausgegeben',
  antragsteller: login,
  entleiher: 'Rover',
  kontakt: 'rover@example.test',
  verantwortlich: 'Rita',
  von: '2027-07-01',
  bis: '2027-07-05',
  notizen: 'Beim Heim abholen',
} satisfies Pick<
  Selectable<VerleihTable>,
  | 'status'
  | 'antragsteller'
  | 'entleiher'
  | 'kontakt'
  | 'verantwortlich'
  | 'von'
  | 'bis'
  | 'notizen'
>;

type PositionRow = Selectable<VerleihPositionTable> & { artikel_id: number };
type HistoryRow = Selectable<VerleihVerlaufTable>;

function withRows(t: TestContext, rows: ReadonlyMap<string, unknown[]>): void {
  t.mock.method(db, 'getDb', () => ({
    selectFrom(table: string) {
      return {
        selectAll() {
          return this;
        },
        innerJoin() {
          return this;
        },
        select() {
          return this;
        },
        orderBy() {
          return this;
        },
        where() {
          return this;
        },
        async execute() {
          const result = rows.get(table);
          assert.ok(result, table);
          return result;
        },
      };
    },
  }));
}

for (const count of [0, 5, 2500]) {
  test(`loan list preserves rows and their order for ${count} loans`, async (t) => {
    const loans = Array.from({ length: count }, (_, index) => {
      const id = count - index;
      return { ...loan, id, version: Buffer.from([id % 256]), entleiher: `Gruppe ${id}` };
    });
    let seed = 6299;
    const randomLoanId = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      // Zero is an orphan, and the final loan always has empty collections.
      return seed % Math.max(count, 1);
    };
    const positions: PositionRow[] = Array.from({ length: count * 8 }, (_, index) => ({
      id: count * 8 + 1 - index,
      verleih_id: randomLoanId(),
      variante_id: index + 10,
      artikel_id: index + 20,
      bezeichnung: `Ausgabe ${index}`,
      menge: 2,
      zurueck: index % 3,
    }));
    const history: HistoryRow[] = Array.from({ length: count * 4 }, (_, index) => ({
      id: index + 1,
      verleih_id: randomLoanId(),
      am: new Date(1700000000000 + (index % 2)),
      von: login,
      text: index % 2 ? 'Bearbeitet' : 'Eingetragen',
    }));
    for (const verleih_id of count > 0 ? [1, 0, 1] : []) {
      history.push({
        id: history.length + 1,
        verleih_id,
        am: new Date(1),
        von: login,
        text: 'Wiederholt',
      });
    }
    const mails = Array.from({ length: count }, () => ({ verleih_id: randomLoanId() }));
    withRows(
      t,
      new Map<string, unknown[]>([
        ['organisation.verleih', loans],
        ['organisation.verleih_position as p', positions],
        ['organisation.verleih_verlauf', history],
        ['organisation.verleih_mail', mails],
      ])
    );

    const actual = await getVerleih();
    const expected: VerleihVorgang[] = loans.map((row) => ({
      id: row.id,
      etag: db.toVersion(row.version),
      status: row.status,
      eingetragenVon: row.antragsteller,
      entleiher: row.entleiher,
      kontakt: row.kontakt,
      verantwortlich: row.verantwortlich,
      von: row.von,
      bis: row.bis,
      notizen: row.notizen,
      positionen: positions
        .filter((p) => p.verleih_id === row.id)
        .map((p) => ({
          id: p.id,
          varianteId: p.variante_id,
          artikelId: p.artikel_id,
          bezeichnung: p.bezeichnung,
          menge: p.menge,
          zurueck: p.zurueck,
        })),
      verlauf: history
        .filter((e) => e.verleih_id === row.id)
        .map((e) => ({
          am: e.am.toISOString(),
          von: e.von,
          text: e.text,
        })),
      mailOffen: mails.filter((m) => m.verleih_id === row.id).length,
    }));
    assert.deepEqual(actual, expected);
  });
}

function versand(id: string, context: InvocationContext, roles?: string[]) {
  const principal = {
    identityProvider: 'aad',
    userId: 'staff',
    userDetails: login,
    userRoles: roles,
  };
  return VerleihVersand(
    new HttpRequest({
      url: `https://example.test/api/intern/pflege/verleih/${id}/versand`,
      method: 'POST',
      params: { id },
      headers: roles
        ? { 'x-ms-client-principal': Buffer.from(JSON.stringify(principal)).toString('base64') }
        : {},
    }),
    context
  );
}

const staff = ['authenticated', 'team_leitende'];

test('read failures propagate and a failed existence check cannot send mail', async (t) => {
  const failure = new Error('SQL unavailable');
  const fail = async () => {
    throw failure;
  };
  t.mock.method(db, 'getDb', () => {
    const query = {
      selectAll: () => query,
      innerJoin: () => query,
      select: () => query,
      orderBy: () => query,
      where: () => query,
      execute: fail,
      executeTakeFirst: fail,
    };
    return { selectFrom: () => query };
  });
  const send = t.mock.method(mail, 'sendMail', async () => undefined);
  const context = new InvocationContext();
  t.mock.method(context, 'error', () => undefined);
  await assert.rejects(getVerleih(), (error) => error === failure);
  await assert.rejects(verleihExistiert(1), (error) => error === failure);
  assert.equal((await versand('1', context, staff)).status, 500);
  assert.equal(send.mock.callCount(), 0);
});

dbTest(
  'the resend route checks only the requested ID before processing its pending mail',
  async (t) => {
    const inserted = await db
      .getDb()
      .insertInto('organisation.verleih')
      .values([loan, { ...loan, entleiher: 'Andere Gruppe' }])
      .output('inserted.id')
      .execute();
    const [id, otherId] = inserted.map((row) => row.id).sort((a, b) => a - b);
    const pending = { empfaenger: 'material@example.test', betreff: 'Ausleihe', text: 'Abholung' };
    await db
      .getDb()
      .insertInto('organisation.verleih_mail')
      .values([
        { ...pending, verleih_id: id },
        { ...pending, verleih_id: id, gesendet: true },
        { ...pending, verleih_id: otherId },
      ])
      .execute();
    const initial = await getVerleih();
    assert.deepEqual(
      initial.map((row) => [row.id, row.mailOffen]),
      [
        [otherId, 1],
        [id, 1],
      ]
    );
    const queries = recordQueries(t);
    const send = t.mock.method(mail, 'sendMail', async () => undefined);
    const context = new InvocationContext();
    t.mock.method(context, 'log', () => undefined);

    assert.equal((await versand(String(id), context)).status, 401);
    assert.equal((await versand(String(id), context, ['authenticated'])).status, 403);
    assert.equal((await versand('0', context, staff)).status, 404);
    assert.equal(queries.length, 0);
    assert.equal((await versand('999999999', context, staff)).status, 404);
    const existenceSql = 'select "id" from "organisation"."verleih" where "id" = @1';
    assert.deepEqual(queries.splice(0), [{ sql: existenceSql, rows: [] }]);
    assert.equal(send.mock.callCount(), 0);

    const response = await versand(String(id), context, staff);
    assert.equal(response.status, 200);
    assert.deepEqual(response.jsonBody, { mailGesendet: true });
    assert.deepEqual(
      queries.filter((q) => q.sql.includes('"organisation"."verleih"')),
      [{ sql: existenceSql, rows: [{ id }] }]
    );
    assert.equal(send.mock.callCount(), 1);
    assert.deepEqual(
      (await getVerleih()).map((row) => [row.id, row.mailOffen]),
      [
        [otherId, 1],
        [id, 0],
      ]
    );
  }
);
