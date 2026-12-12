import * as swa from './deployment';

// SWA writes deployment.ts at build time. ACA runs the same image with revision-scoped names.
const container = typeof process !== 'undefined' && !!process.env.CONTAINER_APP_NAME;
export const PREVIEW_DATABASE = container ? process.env.PREVIEW_DATABASE || null : swa.PREVIEW_DATABASE;
export const PREVIEW_CONTAINER = container ? process.env.PREVIEW_CONTAINER || null : swa.PREVIEW_CONTAINER;
export const PREVIEW_PLAYWRIGHT_API = container ? process.env.PREVIEW_PLAYWRIGHT_API || null : swa.PREVIEW_PLAYWRIGHT_API;
if (container && (PREVIEW_DATABASE || PREVIEW_CONTAINER || PREVIEW_PLAYWRIGHT_API)) {
  const pr = /^website-pr-([1-9]\d{0,5})$/.exec(PREVIEW_DATABASE ?? '')?.[1];
  if (!pr || PREVIEW_CONTAINER !== `pr-${pr}`) throw new Error('Invalid preview deployment');
}
