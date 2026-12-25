import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Database } from './db-schema';
import { databaseExists } from './db-preview';

/** Fixed, isolated dev database on the preview SQL server; never accept caller-provided names. */
export const DEV_DATABASE_NAME = 'website-dev';

/** Create the fixed dev database if missing and wait for it to be online. This module has no drop operation. */
export async function createDevDatabase(
  master: Kysely<Database>,
  options: { sleep?: (milliseconds: number) => Promise<void> } = {}
): Promise<boolean> {
  const created = !(await databaseExists(master, DEV_DATABASE_NAME));
  if (created) {
    await sql
      .raw(
        `CREATE DATABASE [${DEV_DATABASE_NAME}] (EDITION = 'Basic', SERVICE_OBJECTIVE = 'Basic', MAXSIZE = 2 GB) WITH BACKUP_STORAGE_REDUNDANCY = 'LOCAL'`
      )
      .execute(master);
  }
  const sleep =
    options.sleep ??
    ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    const result = await sql<{ state: string }>`
      SELECT state_desc AS state FROM sys.databases WHERE name = ${DEV_DATABASE_NAME}
    `.execute(master);
    if (result.rows[0]?.state === 'ONLINE') return created;
    if (Date.now() > deadline) throw new Error('Dev database did not come online');
    await sleep(5_000);
  }
}
