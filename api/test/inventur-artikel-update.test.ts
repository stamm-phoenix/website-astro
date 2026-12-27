import assert from 'node:assert/strict';
import { VersionConflictError } from '../lib/db';
import {
  createInventarArtikel,
  getInventar,
  updateInventarArtikel,
  zaehleInventarArtikel,
} from '../lib/inventur';
import { INVENTAR_MAX_BESTAND, INVENTAR_MAX_VARIANTEN } from '../lib/inventur-model';
import type { InventarArtikel, InventarArtikelInput } from '../lib/inventur-model';
import { ValidationError } from '../lib/validation/errors';
import { validateInventarArtikel } from '../lib/validation/inventur';
import { dbTest } from './fixtures/database';

const ANNA = 'anna@stamm-phoenix.de';
const BEN = 'ben@stamm-phoenix.de';

function input(count: number): InventarArtikelInput {
  return {
    bezeichnung: 'Stammespulli',
    kategorie: 'kleidung',
    einheit: 'Stück',
    lagerort: 'Keller',
    zustand: 'gut',
    zubehoer: '',
    fehlend: '',
    notizen: '',
    varianten: Array.from({ length: count }, (_, i) => ({
      id: null,
      bezeichnung: `Größe ${i + 1}`,
      bestand: i + 1,
    })),
  };
}

async function load(id: number): Promise<InventarArtikel> {
  const artikel = (await getInventar()).find((row) => row.id === id);
  assert.ok(artikel);
  return artikel;
}

dbTest(
  'an edit can reorder, rename, delete and insert variants while retaining counts',
  async () => {
    const id = await createInventarArtikel(input(3), ANNA);
    const original = await load(id);
    await zaehleInventarArtikel(id, original, original.etag, ANNA);
    const before = await load(id);
    const [first, removed, last] = before.varianten;
    assert.ok(last.gezaehltAm);
    const varianten = [
      { id: null, bezeichnung: removed.bezeichnung, bestand: 7 },
      { ...last, bezeichnung: 'Sondergröße 🧵', bestand: 4 },
      { id: null, bezeichnung: 'Größe 4', bestand: 8 },
      first,
    ];
    await updateInventarArtikel(id, { ...before, varianten }, before.etag, BEN);

    const after = await load(id);
    const [newFirst, , newLast] = after.varianten;
    assert.deepEqual(after.varianten, [
      {
        id: newFirst.id,
        bezeichnung: removed.bezeichnung,
        bestand: 7,
        gezaehltAm: null,
        gezaehltVon: null,
      },
      { ...last, bezeichnung: 'Sondergröße 🧵', bestand: 4 },
      { id: newLast.id, bezeichnung: 'Größe 4', bestand: 8, gezaehltAm: null, gezaehltVon: null },
      first,
    ]);
    assert.ok(newFirst.id > last.id);
    assert.ok(newLast.id > newFirst.id);
    assert.equal(after.bestand, 20);
    assert.equal(after.updatedBy, BEN);
    assert.notEqual(after.etag, before.etag);
  }
);

for (const count of [1, 10, INVENTAR_MAX_VARIANTEN]) {
  dbTest(`an edit updates or replaces all ${count} variants`, async () => {
    const id = await createInventarArtikel(input(count), ANNA);
    const before = await load(id);
    const varianten = before.varianten.toReversed().map((row, i) => ({
      ...row,
      bestand: i === 0 ? INVENTAR_MAX_BESTAND : i,
    }));
    await updateInventarArtikel(id, { ...before, varianten }, before.etag, BEN);
    const updated = await load(id);
    assert.deepEqual(updated.varianten, varianten);

    const replacement = input(count);
    await updateInventarArtikel(id, replacement, updated.etag, BEN);
    const replaced = await load(id);
    assert.deepEqual(
      replaced.varianten.map(({ bezeichnung, bestand }) => ({ bezeichnung, bestand })),
      replacement.varianten.map(({ bezeichnung, bestand }) => ({ bezeichnung, bestand }))
    );
    const ids = replaced.varianten.map((row) => row.id);
    assert.deepEqual(
      ids,
      [...new Set(ids)].sort((a, b) => a - b)
    );
    assert.ok(ids[0] > before.varianten.at(-1)!.id);
  });
}

dbTest('duplicate, foreign and stale edits are rejected without changing the article', async () => {
  const id = await createInventarArtikel(input(2), ANNA);
  const otherId = await createInventarArtikel(input(1), ANNA);
  const before = await load(id);
  const other = await load(otherId);
  const [first, second] = before.varianten;

  assert.throws(
    () =>
      validateInventarArtikel({
        ...before,
        varianten: [first, { ...second, id: first.id }],
      }),
    ValidationError
  );
  await assert.rejects(
    updateInventarArtikel(
      id,
      { ...before, varianten: [first, { ...second, id: other.varianten[0].id }] },
      before.etag,
      BEN
    ),
    ValidationError
  );
  await assert.rejects(
    updateInventarArtikel(id, input(1), '"0000000000000000"', BEN),
    VersionConflictError
  );
  assert.deepEqual(await load(id), before);
  assert.deepEqual(await load(otherId), other);
});

dbTest(
  'a failed SQL insert rolls back variant deletion, updates and the article version',
  async () => {
    const id = await createInventarArtikel(input(2), ANNA);
    const before = await load(id);
    // Bypass HTTP validation to exercise the SQL constraint after the delete and update.
    await assert.rejects(
      updateInventarArtikel(
        id,
        {
          ...before,
          lagerort: 'Garage',
          varianten: [
            { ...before.varianten[0], bestand: 3 },
            { id: null, bezeichnung: 'XL', bestand: 5 },
            { id: null, bezeichnung: 'XXL', bestand: -1 },
          ],
        },
        before.etag,
        BEN
      ),
      /ck_inventar_variante_bestand/
    );
    assert.deepEqual(await load(id), before);
  }
);
