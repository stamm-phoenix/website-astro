/** Safe, idempotent provisioning of the permanent dev database and blob container. No delete/reset command exists. */
import { resolve } from 'node:path';
import { AzureCliCredential } from '@azure/identity';
import { CONFIG } from '../lib/config';
import { createContainerClient, useBlobStorage } from '../lib/blob-storage';
import type { BlobTarget } from '../lib/blob-storage';
import { closeDatabase, createDatabase, getDb, getSqlErrorNumber, useDatabase } from '../lib/db';
import type { DatabaseTarget } from '../lib/db';
import { migrate, readMigrations } from '../lib/db-migrations';
import {
  enablePreviewSettings,
  grantWebsiteAccess,
  isPreviewSeeded,
  markPreviewSeeded,
} from '../lib/db-preview';
import { seedPreviewData } from './preview-seeds';
import { createDevDatabase, DEV_DATABASE_NAME } from '../lib/dev-database';

const STORAGE_ACCOUNT = 'stammphoenixpreviews';
const DEV_CONTAINER = 'website-dev';
function target(database: string): DatabaseTarget {
  return {
    server: CONFIG.database.previewServer,
    database,
    authentication: { type: 'token-credential', options: { credential: new AzureCliCredential() } },
  };
}
const blobs: BlobTarget = {
  account: STORAGE_ACCOUNT,
  container: DEV_CONTAINER,
  credential: new AzureCliCredential(),
};

async function provision(): Promise<void> {
  const container = await createContainerClient(blobs).createIfNotExists();
  const master = createDatabase({ ...target('master'), requestTimeout: 10 * 60_000 });
  let created: boolean;
  try {
    created = await createDevDatabase(master);
  } finally {
    await master.destroy();
  }
  const db = createDatabase(target(DEV_DATABASE_NAME));
  let seeded: boolean;
  try {
    await grantWebsiteAccess(db, CONFIG.azure.clientId);
    const result = await migrate(db, readMigrations(resolve(__dirname, '../migrations')));
    seeded = await isPreviewSeeded(db);
    console.log(
      JSON.stringify({
        database: DEV_DATABASE_NAME,
        created,
        container: DEV_CONTAINER,
        containerCreated: container.succeeded,
        seeded,
        applied: result.applied,
      })
    );
  } finally {
    await db.destroy();
  }
  if (!seeded) {
    useDatabase(target(DEV_DATABASE_NAME));
    const resetBlobs = useBlobStorage(blobs);
    try {
      const preview = getDb();
      await enablePreviewSettings(preview);
      await seedPreviewData();
      await markPreviewSeeded(preview);
    } finally {
      resetBlobs();
      await closeDatabase();
    }
  }
}

if (process.argv.length !== 3 || process.argv[2] !== 'provision') {
  console.error('Usage: bun api/scripts/db-dev.ts provision');
  process.exitCode = 2;
} else {
  provision().catch((error: unknown) => {
    console.error(
      JSON.stringify({
        scope: 'db_dev',
        status: 'failed',
        errorNumber: getSqlErrorNumber(error) ?? null,
        message: error instanceof Error ? error.message : String(error),
      })
    );
    process.exitCode = 1;
  });
}
