import { setTimeout as pause } from 'node:timers/promises';
import { backgroundSettled } from '../../../../api/lib/background';
import { checkConnections, keepDatabaseConnected } from '../../../../api/lib/db';
import { beendeLiveStreams } from '../../../../api/lib/live-stream';
import { getCredential, keepTokensValid } from '../../../../api/lib/token';
import { env } from './env';
import { loadLegacyApi } from './functions/router';

/**
 * What the first request after a start or a pause would otherwise wait for: the code of the API,
 * the access tokens and the database connection. Done once after the start and then kept
 * (`token-keeper.ts`, `keepDatabaseConnected`), only in the web app on Azure.
 */

/** How the services ask for their tokens; Storage asks for one that can be revoked (CAE). */
const TOKENS = [
  { scope: 'https://graph.microsoft.com/.default' },
  { scope: 'https://database.windows.net/.default' },
  { scope: 'https://storage.azure.com/.default', enableCae: true },
];

async function fetchToken({ scope, ...options }: (typeof TOKENS)[number]): Promise<void> {
  try {
    await getCredential().getToken(scope, options);
  } catch (error) {
    report('token', error);
  }
}

export interface WarmUpStep {
  name: string;
  run: () => unknown;
}

/** One line per failure, without the message: it can contain addresses and statements. */
function report(step: string, error: unknown): void {
  const name = error instanceof Error ? error.name : 'UnknownError';
  console.error(JSON.stringify({ level: 'error', event: 'warm-up-failed', step, error: name }));
}

/** One step after the other; between them the server answers what came in meanwhile. */
export async function runSteps(steps: readonly WarmUpStep[]): Promise<void> {
  for (const { name, run } of steps) {
    try {
      await run();
    } catch (error) {
      report(name, error);
    }
    await pause(50);
  }
}

const STEPS: readonly WarmUpStep[] = [
  // Evaluating the whole API at once would block half a CPU for seconds
  { name: 'storage', run: () => import('@azure/storage-blob') },
  { name: 'api', run: loadLegacyApi },
  { name: 'database', run: () => checkConnections() },
  { name: 'live-pages', run: async () => (await import('./livePages')).warmUpLivePages() },
  {
    name: 'campflow',
    run: async () => (await import('../../../../api/lib/campflow-warm')).warmCampflowCopies(),
  },
];

/** The web app on Azure: not a job, not the demo mode, not a test or a build. */
export function isDeployedServer(): boolean {
  return !!process.env.CONTAINER_APP_NAME && !process.env.CONTAINER_APP_JOB_NAME && !env.mockApi;
}

/** Called before the server listens, so every client uses the kept tokens and connections. */
export function startWarmUp(): void {
  if (!isDeployedServer()) return;
  keepTokensValid((error) => report('token', error));
  const disconnect = keepDatabaseConnected((error) => report('database', error));
  // Live connections would hold up the end for its whole grace period; their pages come back to
  // another replica
  process.once('SIGTERM', beendeLiveStreams);
  // Open connections would keep the process from exiting after the last request; a mail that is
  // still being written needs them
  process.once('sveltekit:shutdown', () => {
    void backgroundSettled()
      .then(disconnect)
      .catch((error: unknown) => report('shutdown', error));
  });
  // The server listens before the first timer runs
  setTimeout(() => {
    for (const token of TOKENS) void fetchToken(token);
    void runSteps(STEPS);
  }, 100).unref();
}
