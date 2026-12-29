import { previewNumber } from '../../../../api/lib/preview-config';
import { IS_DEV_DEPLOYMENT, PREVIEW_DATABASE } from '../../../../api/lib/runtime-deployment';
import { DEV_HOST } from '../../../../api/lib/dev-deployment';
/**
 * Values read from the environment: secrets and switches only (see AGENTS.md
 * „Configuration“). Everything else is in `config.ts`.
 */
function read(name: string): string | undefined {
  return process.env[name] || undefined;
}

export const env = {
  dev: IS_DEV_DEPLOYMENT,
  /** Set by Azure Container Apps in every container: of the web app, or of a job (timers). */
  get inAzure(): boolean {
    return read('CONTAINER_APP_NAME') !== undefined || read('CONTAINER_APP_JOB_NAME') !== undefined;
  },
  /** Local demo mode with the mock API of website-astro (`bun run dev:mock`). */
  get mockApi(): boolean {
    return read('MOCK_API') === '1';
  },
  /**
   * Whether the public pages are rendered live (`livePages.ts`). Dev and previews do so to try it;
   * production serves the baked pages until `livePublicPages` in
   * `infrastructure/production.parameters.json` sets `LIVE_PUBLIC_PAGES=1`.
   */
  get livePages(): boolean {
    const value = read('LIVE_PUBLIC_PAGES');
    return value === undefined ? !!PREVIEW_DATABASE : value === '1';
  },
  /** Encrypts the login cookie; a Container App secret. */
  get sessionSecret(): string {
    const value = read('SESSION_SECRET');
    if (!value || value.length < 32)
      throw new Error('SESSION_SECRET missing or shorter than 32 characters');
    return value;
  },
};

/** Never let a label or revision mix-up expose real data on a preview host. */
export function matchesDeployment(host: string): boolean {
  const pr = previewNumber(host);
  if (pr) return PREVIEW_DATABASE === `website-pr-${pr}`;
  if (host === DEV_HOST) return env.dev;
  if (env.dev) return false;
  return !PREVIEW_DATABASE && !host.includes('---');
}
