/**
 * How a page and the API agree on outdated answers (`external-copy.ts`). Imported by the browser
 * too, so keep this file free of imports.
 */

/** Request: the page shows an outdated answer and asks again for the new one. */
export const STALE_OK_HEADER = 'x-stale-ok';
/** Response: the answer is outdated, a new one is being read. */
export const STALE_HEADER = 'x-stale';
