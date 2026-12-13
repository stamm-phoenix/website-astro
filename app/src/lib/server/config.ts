/**
 * Non-secret configuration of this app. Secrets and switches come from the environment
 * (`env.ts`); the configuration shared with website-astro stays in its `api/lib/config.ts`.
 */
import { previewNumber } from '../../../../api/lib/preview-config';
import { IS_PR_PREVIEW } from '../../../../api/lib/runtime-deployment';
import { CONFIG } from '../../../../api/lib/config';

const ENVIRONMENT_DOMAIN = 'proudfield-37525178.germanywestcentral.azurecontainerapps.io';

export const APP_CONFIG = {
  // PR previews use a separate registration with no Graph application roles.
  azure: {
    tenantId: CONFIG.azure.tenantId,
    appClientId: CONFIG.azure.clientId,
  },
  /** Hosts this app answers on; every one needs its login callback in the app registration. */
  hosts: {
    production: `stamm-phoenix-web.${ENVIRONMENT_DOMAIN}`,
    isPreview(host: string): boolean {
      return previewNumber(host) !== undefined;
    },
  },
  session: {
    cookie: 'lw_session',
    loginCookie: 'lw_login',
    /** A login lasts two weeks; the teams are checked again on every request (`roles.ts`). */
    maxAgeSeconds: IS_PR_PREVIEW ? 60 * 60 : 14 * 24 * 60 * 60,
    loginMaxAgeSeconds: 10 * 60,
  },
  /** How long the teams of a person are trusted before Graph is asked again. */
  roleCacheMs: 5 * 60_000,
} as const;
