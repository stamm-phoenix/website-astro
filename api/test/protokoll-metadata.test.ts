import assert from 'node:assert/strict';
import { dbTest } from './fixtures/database';
import { getDb, VersionConflictError } from '../lib/db';
import * as graph from '../lib/sharepoint-data-access';
import {
  withProtokollMetadata,
  withProtokollMetadataList,
  updateProtokollMetadata,
  completeProtokollDelivery,
  createProtokollMetadata,
} from '../lib/protokoll-metadata';
import { driveItem } from './fixtures/protokolle';
import type { ProtokollFields } from '../lib/protokolle';

/** Stored workflow of files that already went through a review. */
async function store(driveId: string, workflows: Record<string, ProtokollFields>): Promise<void> {
  await getDb()
    .insertInto('organisation.protokoll')
    .values(
      Object.entries(workflows).map(([item_id, fields]) => ({
        drive_id: driveId,
        item_id,
        fields: JSON.stringify(fields),
      }))
    )
    .execute();
}

dbTest(
  'SQL reservation has one winner and external file edits invalidate the combined ETag',
  async (t) => {
    const drive = 'race-reservation';
    const item = driveItem({});
    await store(drive, { [item.id]: { Status: 'Freigegeben' } });
    t.mock.method(graph, 'getSharePointDriveItem', async () => item);
    const loaded = await withProtokollMetadata(drive, item);
    const results = await Promise.allSettled(
      [1, 2].map(() =>
        updateProtokollMetadata(
          drive,
          item.id,
          { Versand: '{"state":"attempted"}' },
          loaded.metadata!.etag
        )
      )
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(
      results.filter(
        (result) => result.status === 'rejected' && result.reason instanceof VersionConflictError
      ).length,
      1
    );
    const current = await withProtokollMetadata(drive, item);
    item.cTag = 'external edit';
    await assert.rejects(
      updateProtokollMetadata(drive, item.id, { Status: 'Verschickt' }, current.metadata!.etag),
      VersionConflictError
    );
    const edited = await withProtokollMetadata(drive, item);
    await updateProtokollMetadata(drive, item.id, { Termin: '2026-10-20' }, edited.metadata!.etag);
    t.mock.method(graph, 'getSharePointDriveItem', async () => {
      throw new Error('No Graph read after delivery');
    });
    await assert.rejects(
      completeProtokollDelivery(drive, item.id, 'another attempt'),
      VersionConflictError
    );
    await completeProtokollDelivery(drive, item.id, '{"state":"attempted"}', '{"state":"sent"}');
    const completed = await withProtokollMetadata(drive, item);
    assert.equal(completed.metadata!.fields.Termin, '2026-10-20');
    assert.equal(completed.metadata!.fields.Status, 'Verschickt');
    await assert.rejects(
      completeProtokollDelivery(drive, item.id, '{"state":"attempted"}'),
      VersionConflictError
    );
  }
);
dbTest(
  'a listing between file creation and initial workflow save does not lose the draft',
  async () => {
    const item = driveItem({}, { id: 'new-file' });
    await withProtokollMetadata('create-race', item);
    await createProtokollMetadata('create-race', item.id, {
      Status: 'Entwurf',
      ErstelltVon: 'author@example.test',
    });
    assert.equal(
      (await withProtokollMetadata('create-race', item)).metadata?.fields.Status,
      'Entwurf'
    );
  }
);

dbTest(
  'the list reads the stored workflow of all files and creates rows only for new ones',
  async () => {
    const reviewed = driveItem({}, { id: 'reviewed' });
    const approved = driveItem({}, { id: 'approved' });
    const added = driveItem({}, { id: 'added' });
    await store('list', { reviewed: { Status: 'Review' }, approved: { Status: 'Freigegeben' } });
    // The same file id in another library must not be mixed up
    await store('list-other', { approved: { Status: 'Verschickt' } });

    const listed = await withProtokollMetadataList('list', [approved, added, reviewed]);

    assert.deepEqual(
      listed.map((item) => [item.id, item.metadata?.fields.Status, item.listItem]),
      [
        ['approved', 'Freigegeben', undefined],
        ['added', undefined, undefined],
        ['reviewed', 'Review', undefined],
      ]
    );
    // The same versions as reading each file on its own, so saving from the list still works
    for (const item of [approved, added, reviewed]) {
      assert.equal(
        listed.find((entry) => entry.id === item.id)?.metadata?.etag,
        (await withProtokollMetadata('list', item)).metadata?.etag
      );
    }
    const rows = await getDb()
      .selectFrom('organisation.protokoll')
      .select('item_id')
      .where('drive_id', '=', 'list')
      .orderBy('item_id')
      .execute();
    assert.deepEqual(
      rows.map((row) => row.item_id),
      ['added', 'approved', 'reviewed']
    );
  }
);
