import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import test, { after, before } from 'node:test';
import type { TestContext } from 'node:test';
import { sql } from 'kysely';
import { backgroundSettled } from '../../lib/background';
import { createDatabase, getDb, useDatabase } from '../../lib/db';
import type { DatabaseTarget } from '../../lib/db';
import { migrate, readMigrations } from '../../lib/db-migrations';
import { invalidateNikolausSettingsCache } from '../../lib/nikolaus-settings-cache';

/**
 * Tests that use the database run against a real SQL Server, e.g. the container
 *
 *   docker run -d -p 1433:1433 -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD='Test_Passw0rd!' \
 *     mcr.microsoft.com/mssql/server:2022-latest
 *
 * with `TEST_SQL_PASSWORD` (and optionally `TEST_SQL_SERVER`, `TEST_SQL_PORT`) set. Without it
 * they are skipped locally; in CI they are required.
 */
const password = process.env.TEST_SQL_PASSWORD;
if (!password && process.env.CI === 'true') {
  throw new Error('TEST_SQL_PASSWORD is required in CI: database tests must not be skipped');
}

export const SKIP = password ? false : 'TEST_SQL_PASSWORD is not set (no SQL Server for tests)';

/** The test SQL Server, connected to `database`. */
export function target(database: string): DatabaseTarget {
  return {
    server: process.env.TEST_SQL_SERVER ?? 'localhost',
    port: Number(process.env.TEST_SQL_PORT ?? 1433),
    database,
    trustServerCertificate: true,
    authentication: {
      type: 'default',
      options: { userName: process.env.TEST_SQL_USER ?? 'sa', password: password ?? '' },
    },
  };
}

let registered = false;

/**
 * Creates a database of its own for the test file (files run in parallel), applies the
 * migrations and drops it after the last test.
 */
function useTestDatabase(): void {
  if (registered || !password) return;
  registered = true;
  const name = `nikolaus_test_${process.pid}_${randomBytes(4).toString('hex')}`;
  let close: (() => Promise<void>) | undefined;
  before(async () => {
    const master = createDatabase(target('master'));
    try {
      await sql.raw(`CREATE DATABASE [${name}]`).execute(master);
      await sql.raw(`ALTER DATABASE [${name}] SET READ_COMMITTED_SNAPSHOT ON`).execute(master);
    } finally {
      await master.destroy();
    }
    close = useDatabase(target(name));
    await migrate(getDb(), readMigrations(resolve(__dirname, '../../../migrations')));
  });
  after(async () => {
    // It would open the closed database again and keep the process running
    await backgroundSettled();
    await close?.();
    const master = createDatabase(target('master'));
    try {
      await sql
        .raw(
          `ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${name}]`
        )
        .execute(master);
    } finally {
      await master.destroy();
    }
  });
}

/**
 * Deletes all data and puts the Nikolaus settings back to the values of the migration
 * (`fixtures/nikolaus-settings.ts`), so every test starts the same.
 */
export async function resetDatabase(): Promise<void> {
  await backgroundSettled();
  await sql`
    DELETE FROM newsletter.delivery;
    DELETE FROM newsletter.issue;
    DELETE FROM postfach.zustaendigkeit;
    DELETE FROM postfach.erledigung;
    DELETE FROM postfach.gelesen;
    DELETE FROM postfach.leser;
    DELETE FROM nikolaus.assignment;
    DELETE FROM nikolaus.dispo_visit;
    DELETE FROM nikolaus.helper_availability;
    DELETE FROM nikolaus.helper;
    DELETE FROM nikolaus.booking;
    DELETE FROM organisation.staff_usage;
    DELETE FROM nikolaus.state;
    DELETE FROM nikolaus.audit_log;
    DELETE FROM organisation.protokoll;
    DELETE FROM organisation.protokoll_import;
    DELETE FROM organisation.protokoll_content_version;
    UPDATE organisation.protokoll_cutover SET mode = 'frozen', sql_started = 0 WHERE id = 1;
    DELETE FROM organisation.task_reminder_delivery;
    DELETE FROM protokoll.erinnerung;
    DELETE FROM organisation.checklist;
    DELETE FROM organisation.task_recognition;
    DELETE FROM organisation.task;
    DELETE FROM organisation.template;
    DELETE FROM organisation.project;
    DELETE FROM content.faq;
    DELETE FROM content.blog_image;
    DELETE FROM content.blog_post;
    DELETE FROM content.gruppenstunde;
    DELETE FROM content.leitende_team;
    DELETE FROM content.leitende;
    DELETE FROM content.team
      WHERE name NOT IN (N'Vorstand', N'Wölflinge', N'Jungpfadfinder', N'Pfadfinder', N'Rover');
    DELETE FROM content.sharepoint_import;
    UPDATE content.id_counter SET last_id = 0;
    DELETE FROM content.aktion_stufe;
    DELETE FROM content.aktion_download;
    DELETE FROM content.aktion;
    DELETE FROM content.aktion_stufe_option
      WHERE name NOT IN (N'Wölflinge', N'Jungpfadfinder', N'Pfadfinder', N'Rover', N'Leitende');
    DELETE FROM organisation.beleg;
    DELETE FROM organisation.beleg_campflow;
    DELETE FROM organisation.staff_changelog_seen;
    DELETE FROM organisation.staff_favorites;
    DELETE FROM organisation.staff_settings;
    DELETE FROM organisation.person;
    DELETE FROM reise.gesehen;
    DELETE FROM reise.reaktion;
    DELETE FROM reise.kommentar;
    DELETE FROM reise.gast;
    DELETE FROM reise.foto;
    DELETE FROM reise.beitrag;
    DELETE FROM reise.mitglied;
    DELETE FROM reise.tagebuch;
    DELETE FROM organisation.verleih_mail;
    DELETE FROM organisation.verleih_verlauf;
    DELETE FROM organisation.verleih_position;
    DELETE FROM organisation.verleih;
    UPDATE organisation.verleih_einstellung SET materialwart = N'' WHERE id = 1;
    DELETE FROM organisation.inventar_variante;
    DELETE FROM organisation.inventar_artikel;
    DELETE FROM content.instagram_token;
    DELETE FROM gruppenstunde.attendance;
    DELETE FROM gruppenstunde.meeting;
    DELETE FROM protokoll.revision;
    DELETE FROM protokoll.sperre;
    DELETE FROM protokoll.protokoll;
    DELETE FROM sammel.payment_event;
    DELETE FROM sammel.payment_email;
    DELETE FROM sammel.payment;
    DELETE FROM sammel.order_item;
    DELETE FROM sammel.member_order;
    DELETE FROM sammel.invitation;
    DELETE FROM sammel.link_quota;
    DELETE FROM sammel.catalog_variant;
    DELETE FROM sammel.catalog_item;
    DELETE FROM sammel.campaign;
    DELETE FROM abstimmung.stimme;
    DELETE FROM abstimmung.teilnahme;
    DELETE FROM abstimmung.optionen;
    DELETE FROM abstimmung.abstimmung;
    DELETE FROM problem.meldung;
    UPDATE nikolaus.settings SET
      public_active = 0, staff_active = 1, maintenance = 0, pending_hold_minutes = 120,
      change_deadline_hours = 24, base_name = N'Pfarrheim', base_latitude = 47.90885,
      base_longitude = 11.84664, service_postal_codes = N'["83620","83052"]',
      far_distance_km = 8, updated_by = N'';
    DELETE FROM nikolaus.day;
    INSERT INTO nikolaus.day (date, start_time, end_time, teams) VALUES
      ('2026-12-05', '17:00', '21:00', 2),
      ('2026-12-06', '17:00', '21:00', 3);
  `.execute(getDb());
  invalidateNikolausSettingsCache();
}

/** A test that needs the database; it starts with empty tables. */
export function dbTest(name: string, fn: (t: TestContext) => Promise<void>): void {
  useTestDatabase();
  test(name, { skip: SKIP }, async (t) => {
    await resetDatabase();
    await fn(t);
  });
}

export interface RecordedQuery {
  sql: string;
  rows: unknown[];
}

/** Records the statements sent through `getDb()` from now on, with the rows they returned. */
export function recordQueries(t: TestContext): RecordedQuery[] {
  const executor = getDb().getExecutor();
  const original = executor.executeQuery.bind(executor);
  const queries: RecordedQuery[] = [];
  t.mock.method(executor, 'executeQuery', async (...args: Parameters<typeof original>) => {
    const result = await original(...args);
    queries.push({ sql: args[0].sql, rows: result.rows });
    return result;
  });
  return queries;
}
