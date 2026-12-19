import { monitor, flushMonitoring } from '#lib/server/monitoring';
/**
 * Entry of the Container Apps Jobs that run the timers of website-astro
 * (`.github/scripts/timer-jobs.sh`), built to `build/jobs/timer.js` by `vite.jobs.config.ts`:
 *
 *   node build/jobs/timer.js <timer>           runs one timer, e.g. taskReminders
 *   node build/jobs/timer.js check-identity  only signs in to Azure SQL and Graph and reads
 *                                             `SELECT 1` from the database; sends nothing
 */
import './newsletter';
import { sql } from 'kysely';
import { closeDatabase, getDb } from '../../../api/lib/db';
import { env } from '#lib/server/env';
import { loadLegacyTimers, registeredTimers, runTimer } from '#lib/server/functions/timers';
import { getCredential } from '../../../api/lib/token';

const SCOPES = ['https://database.windows.net/.default', 'https://graph.microsoft.com/.default'];

async function checkIdentity(): Promise<number> {
  console.info(`[timer] in Azure: ${env.inAzure}`);
  for (const scope of SCOPES) {
    try {
      await getCredential().getToken(scope);
      console.info(`[timer] token for ${scope}: ok`);
    } catch (error) {
      console.error(`[timer] token for ${scope} failed:`, error instanceof Error ? error.name : '');
      return 1;
    }
  }
  try {
    await sql`SELECT 1 AS ok`.execute(getDb());
    console.info('[timer] database: ok');
  } catch (error) {
    console.error('[timer] database failed:', error instanceof Error ? error.name : '');
    return 1;
  } finally {
    await closeDatabase();
  }
  return 0;
}

const arg = process.argv[2];
try {
  if (arg !== 'check-identity') await loadLegacyTimers();
  const name =
    arg === 'check-identity'
      ? arg
      : (registeredTimers().find((item) => item.name === arg)?.name ?? 'unknown');
  process.exitCode = await monitor(
    `job ${name}`,
    () => (arg === 'check-identity' ? checkIdentity() : runTimer(arg)),
    (code) => (code === 0 ? 200 : 500)
  );
} catch {
  console.error(JSON.stringify({ event: 'timer-start-failed' }));
  process.exitCode = 1;
} finally {
  await flushMonitoring();
}
// Open database pools would keep the process alive.
process.exit(process.exitCode);
