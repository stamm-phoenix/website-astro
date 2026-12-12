import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import { ReiseExport } from '../endpoints/intern-reisetagebuch-export';
import type { ReiseExportDatei } from '../lib/reisetagebuch-model';
import {
  ANNA,
  BEN,
  beitrag,
  call,
  einladen,
  hochladen,
  neuesTagebuch,
  setup,
} from './fixtures/reisetagebuch';

dbTest(
  'the export lists the files on posts in the order of the timeline, for everyone with access',
  async (t) => {
    setup(t);
    const id = await neuesTagebuch();
    await einladen(id, BEN, 'besucher');
    const spaet = await hochladen(id);
    const frueh1 = await hochladen(id);
    const frueh2 = await hochladen(id);
    // Uploaded but on no post: not in the export
    await hochladen(id);
    await beitrag(id, [spaet.id], ANNA, '2026-07-26');
    await beitrag(id, [frueh2.id, frueh1.id], ANNA, '2026-07-24');
    const antwort = await call(ReiseExport, {
      login: BEN,
      method: 'GET',
      params: { id: String(id) },
    });
    assert.equal(antwort.status, 200);
    const { dateien } = antwort.jsonBody as { dateien: ReiseExportDatei[] };
    assert.deepEqual(
      dateien.map((d) => [d.fotoId, d.typ]),
      [
        [frueh2.id, 'jpg'],
        [frueh1.id, 'jpg'],
        [spaet.id, 'jpg'],
      ]
    );
    assert.ok(dateien.every((d) => d.bytes > 0));
    const fremd = await call(ReiseExport, {
      login: 'carla@example.test',
      method: 'GET',
      params: { id: String(id) },
    });
    assert.equal(fremd.status, 404);
  }
);
