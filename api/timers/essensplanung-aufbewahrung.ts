import { app, type Timer, type InvocationContext } from '@azure/functions';
import { anonymizeExpired } from '../lib/anwesenheit';
import { raeumeAuf } from '../lib/essen-aufbewahrung';
import { EnvironmentVariable, findEnvironment } from '../lib/environment';
import { purgeExpiredProblemMeldungen } from '../lib/problemmeldungen';
import { purgeExpiredSchnupperAnfragen } from '../lib/schnupperanfragen';

/** Runs one step; a failure is logged and must not keep the other steps from their data. */
async function step(
  context: InvocationContext,
  name: string,
  run: () => Promise<unknown>
): Promise<boolean> {
  try {
    context.log(`[${name}]`, JSON.stringify(await run()));
    return true;
  } catch (error) {
    // Avoid storing SQL details, addresses or names in host exception logs.
    context.error(`[${name}] failed`, error instanceof Error ? error.name : 'UnknownError');
    return false;
  }
}

/**
 * Daily retention: deletes expired Planungen of the Essensplanung (`docs/essensplanung.md`),
 * removes the names from old attendance (`docs/anwesenheit.md`) and deletes the Schnupperanfragen
 * and Problemmeldungen past the periods promised on `/datenschutz`, also when no leader opens these
 * modules. A Container Apps Job (`docs/aufgaben-timer.md`); the web app never registers it.
 */
export async function essensplanungAufbewahrungTimer(
  _timer: Timer,
  context: InvocationContext
): Promise<void> {
  if (findEnvironment(EnvironmentVariable.ESSENSPLANUNG_AUFBEWAHRUNG_ENABLED) !== 'true') {
    context.log('[essensplanung-aufbewahrung] disabled');
    return;
  }
  const done = [
    await step(context, 'essensplanung-aufbewahrung', () => raeumeAuf()),
    await step(context, 'anwesenheit-aufbewahrung', async () => ({
      anonymisiert: await anonymizeExpired(),
    })),
    await step(context, 'schnupperanfragen-aufbewahrung', async () => ({
      geloescht: await purgeExpiredSchnupperAnfragen(),
    })),
    await step(context, 'problemmeldungen-aufbewahrung', async () => ({
      geloescht: await purgeExpiredProblemMeldungen(),
    })),
  ];
  if (done.includes(false)) throw new Error('Retention failed');
}

app.timer('essensplanungAufbewahrung', {
  schedule: '0 23 3 * * *',
  useMonitor: true,
  runOnStartup: false,
  handler: essensplanungAufbewahrungTimer,
});
