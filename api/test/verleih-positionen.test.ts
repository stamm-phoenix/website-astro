import assert from 'node:assert/strict';
import { sql } from 'kysely';
import { getDb, inTransaction, lockResource } from '../lib/db';
import { createInventarArtikel } from '../lib/inventur';

import { validateVerleih } from '../lib/validation/verleih';
import { getVerleih } from '../lib/verleih-lesen';
import type { VerleihInput } from '../lib/verleih-model';
import { speichereVerleihPositionen } from '../lib/verleih-positionen';
import { changeVerleih, saveVerleih } from '../lib/verleih-schreiben';
import { dbTest } from './fixtures/database';

const ACTOR = 'anna@stamm-phoenix.de';

async function material(count: number): Promise<{ id: number; varianten: number[] }> {
  const id = await createInventarArtikel(
    {
      bezeichnung: 'Kohte',
      kategorie: 'zelt',
      einheit: 'Stück',
      lagerort: '',
      zustand: 'gut',
      zubehoer: '',
      fehlend: '',
      notizen: '',
      varianten: Array.from({ length: count }, (_, i) => ({
        id: null,
        bezeichnung: i === 0 ? '' : `Größe ${i + 1}`,
        bestand: 3,
      })),
    },
    ACTOR
  );
  const rows = await getDb()
    .selectFrom('organisation.inventar_variante')
    .select('id')
    .where('artikel_id', '=', id)
    .orderBy('sortierung')
    .execute();
  return { id, varianten: rows.map((r) => r.id) };
}

function input(varianten: number[], menge = 1): VerleihInput {
  return {
    entleiher: 'Rover',
    kontakt: '',
    verantwortlich: '',
    von: '2098-07-01',
    bis: '2098-07-05',
    notizen: '',
    positionen: varianten.map((varianteId) => ({ varianteId, menge })),
  };
}

function stockError(available: number): { fields: { positionen: string } } {
  return {
    fields: {
      positionen: `Kohte: Im gewählten Zeitraum sind ${available} verfügbar. Bitte Mengen oder Zeitraum ändern.`,
    },
  };
}

dbTest('60 valid positions are stored with their own labels and quantities', async () => {
  const { varianten } = await material(60);
  const value = input(varianten);
  value.positionen[59].menge = 3;
  const id = await saveVerleih(validateVerleih(value), ACTOR);
  const [loan] = await getVerleih();
  assert.equal(loan.id, id);
  assert.equal(loan.positionen.length, 60);
  assert.equal(new Set(loan.positionen.map((p) => p.id)).size, 60);
  const byVariant = new Map(loan.positionen.map((p) => [p.varianteId, p]));
  value.positionen.forEach((p, i) => {
    const row = byVariant.get(p.varianteId);
    assert.ok(row);
    assert.equal(row.bezeichnung, i === 0 ? 'Kohte' : `Kohte · Größe ${i + 1}`);
    assert.equal(row.menge, p.menge);
    assert.equal(row.zurueck, 0);
  });
});

dbTest(
  'a mixed edit preserves history and returned quantities and rolls back on abort',
  async () => {
    const {
      id: artikelId,
      varianten: [kept, removed, addedA, addedB],
    } = await material(4);
    const id = await saveVerleih(input([kept, removed], 3), ACTOR);
    const [created] = await getVerleih();
    const original = created.positionen.find((p) => p.varianteId === kept)!;
    await changeVerleih(
      id,
      created.etag,
      {
        aktion: 'rueckgabe',
        nachricht: '',
        rueckgaben: [{ positionId: original.id, menge: 2, schaden: '' }],
      },
      ACTOR
    );
    await getDb()
      .updateTable('organisation.inventar_artikel')
      .set({ bezeichnung: 'Neue Kohte' })
      .where('id', '=', artikelId)
      .execute();
    const before = await getVerleih();
    const edited = input([addedA, kept, addedB], 2);
    edited.bis = '2098-07-06';

    await assert.rejects(saveVerleih(input([addedA], 4), ACTOR, id, before[0].etag), {
      fields: { positionen: 'Material mit einer Rückgabe kann nicht entfernt werden.' },
    });
    await assert.rejects(saveVerleih(input([addedA, kept]), ACTOR, id, before[0].etag), {
      fields: {
        positionen: 'Die Menge darf nicht kleiner sein als die bereits zurückgegebene Menge.',
      },
    });
    await assert.rejects(
      inTransaction(async (trx) => {
        await lockResource(trx, 'inventur-verleih');
        assert.equal(await speichereVerleihPositionen(trx, id, edited, true), false);
        throw new Error('Abort after writing positions');
      }),
      /Abort after writing positions/
    );
    assert.deepEqual(await getVerleih(), before);

    await saveVerleih(edited, ACTOR, id, before[0].etag);
    const [loan] = await getVerleih();
    const byVariant = new Map(loan.positionen.map((p) => [p.varianteId, p]));
    assert.equal(byVariant.size, 3);
    assert.deepEqual(byVariant.get(kept), { ...original, menge: 2, zurueck: 2 });
    assert.equal(byVariant.get(addedA)?.bezeichnung, 'Neue Kohte · Größe 3');
    assert.equal(byVariant.get(addedB)?.bezeichnung, 'Neue Kohte · Größe 4');
    assert.equal(byVariant.has(removed), false);
    await saveVerleih(input([kept], 2), ACTOR, id, loan.etag);
    assert.equal((await getVerleih())[0].status, 'abgeschlossen');
  }
);

dbTest('reservations are grouped by variant and validation follows input order', async () => {
  const {
    varianten: [overdue, reserved, free],
  } = await material(3);
  await saveVerleih({ ...input([overdue], 2), von: '2000-01-01', bis: '2000-01-02' }, ACTOR);
  await saveVerleih(input([reserved], 2), ACTOR);
  const missing = 2_147_483_647;
  const before = await getVerleih();

  await assert.rejects(saveVerleih(input([free, overdue, missing], 2), ACTOR), stockError(1));
  await assert.rejects(saveVerleih(input([free, missing, overdue], 2), ACTOR), {
    fields: { positionen: 'Ein ausgewähltes Material wurde entfernt. Bitte neu laden.' },
  });
  await assert.rejects(
    saveVerleih({ ...input([free, reserved], 2), von: '2098-07-05', bis: '2098-07-06' }, ACTOR),
    stockError(1)
  );
  await assert.rejects(
    saveVerleih({ ...input([reserved], 2), von: '2000-01-01', bis: '2000-01-02' }, ACTOR),
    stockError(1)
  );
  assert.deepEqual(await getVerleih(), before);
  await saveVerleih({ ...input([free, reserved], 3), von: '2098-07-06', bis: '2098-07-07' }, ACTOR);
});

dbTest('a dropped transaction discards the batch and releases the inventory lock', async () => {
  const { varianten } = await material(3);
  const value = input(varianten, 3);
  const id = await saveVerleih(input([varianten[0]]), ACTOR);
  const before = await getVerleih();
  const dropped = await inTransaction(async (trx) => {
    await lockResource(trx, 'inventur-verleih');
    const session = await sql<{ id: number }>`select @@SPID as id`.execute(trx);
    const sessionId = session.rows[0].id;
    assert.ok(Number.isInteger(sessionId));
    assert.equal(await speichereVerleihPositionen(trx, id, value, false), false);
    await sql`KILL ${sql.lit(sessionId)}`.execute(getDb());
    return 'committed';
  }).catch((error: unknown) => error);
  assert.ok(dropped instanceof Error);
  assert.deepEqual(await getVerleih(), before);

  await saveVerleih(value, ACTOR, id, before[0].etag);
  assert.equal((await getVerleih())[0].positionen.length, 3);
});
