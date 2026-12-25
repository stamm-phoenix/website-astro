import { seedPreviewVerleih } from '../lib/db-preview-verleih';
import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import { getDb } from '../lib/db';
import { createInventarArtikel } from '../lib/inventur';

dbTest('the preview loan is seeded once', async () => {
  const db = getDb();
  await createInventarArtikel(
    {
      bezeichnung: 'Zelt (Test)',
      kategorie: 'zelt',
      einheit: 'Stück',
      lagerort: '',
      zustand: 'gut',
      zubehoer: '',
      fehlend: '',
      notizen: '',
      varianten: [{ id: null, bezeichnung: '', bestand: 2 }],
    },
    'test'
  );
  await seedPreviewVerleih();
  await seedPreviewVerleih();
  const previewMails = await db.selectFrom('organisation.verleih_mail').selectAll().execute();
  assert.equal(previewMails.length, 1);
  assert.equal(previewMails[0].gesendet, true);
});
