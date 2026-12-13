import * as swa from './deployment';
import { validDevDeployment } from './dev-deployment';

// SWA writes deployment.ts at build time. ACA runs the same image with revision-scoped names.
const container = typeof process !== 'undefined' && !!process.env.CONTAINER_APP_NAME;
const appName = container ? process.env.CONTAINER_APP_NAME : undefined;
const configuredEnvironment = container ? process.env.APP_ENVIRONMENT : undefined;
const devApp = appName === 'stamm-phoenix-dev';

export const APP_ENVIRONMENT = configuredEnvironment ?? (container ? 'production' : 'local');
export const IS_DEV_DEPLOYMENT = APP_ENVIRONMENT === 'dev';
export const PREVIEW_DATABASE = container
  ? process.env.PREVIEW_DATABASE || null
  : swa.PREVIEW_DATABASE;
export const PREVIEW_CONTAINER = container
  ? process.env.PREVIEW_CONTAINER || null
  : swa.PREVIEW_CONTAINER;
export const PREVIEW_PLAYWRIGHT_API = container
  ? process.env.PREVIEW_PLAYWRIGHT_API || null
  : swa.PREVIEW_PLAYWRIGHT_API;

export const IS_PR_PREVIEW = container && configuredEnvironment === 'preview';

if (devApp || configuredEnvironment === 'dev') {
  if (
    !validDevDeployment({
      appName,
      appEnvironment: configuredEnvironment,
      database: PREVIEW_DATABASE ?? undefined,
      container: PREVIEW_CONTAINER ?? undefined,
      playwrightApi: PREVIEW_PLAYWRIGHT_API ?? undefined,
    })
  ) {
    throw new Error('Invalid dev deployment configuration');
  }
} else if (
  container &&
  (IS_PR_PREVIEW ||
    appName?.startsWith('stamm-phoenix-pr-') ||
    PREVIEW_DATABASE ||
    PREVIEW_CONTAINER ||
    PREVIEW_PLAYWRIGHT_API)
) {
  const pr = /^website-pr-([1-9]\d{0,5})$/.exec(PREVIEW_DATABASE ?? '')?.[1];
  if (
    !IS_PR_PREVIEW ||
    !pr ||
    appName !== `stamm-phoenix-pr-${pr}` ||
    PREVIEW_CONTAINER !== `pr-${pr}`
  ) {
    throw new Error('Invalid preview deployment');
  }
}
