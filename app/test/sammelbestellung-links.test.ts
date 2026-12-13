import { expect, test } from 'bun:test';
import type { HttpRequest } from '@azure/functions';
import { getSiteUrl } from '../../api/lib/site-url';
import { sammelUrl } from '../../api/lib/sammelbestellung-list';
import { APP_CONFIG } from '../src/lib/server/config';

/** A request as the adapter hands it to the endpoints (src/lib/server/functions/router.ts). */
function requestTo(url: string, headers: Record<string, string> = {}): HttpRequest {
  return { url, headers: new Headers(headers) } as unknown as HttpRequest;
}

const PRODUCTION = `https://${APP_CONFIG.hosts.production}`;
const PREVIEW =
  'https://stamm-phoenix-pr-12.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io';

test('private links stay on their own deployment', () => {
  expect(getSiteUrl(requestTo(PREVIEW))).toBe(PREVIEW);
  expect(getSiteUrl(requestTo(PRODUCTION))).toBe(PRODUCTION);
  process.env.SAMMELBESTELLUNG_LINK_SECRET ??= 'x'.repeat(32);
  const link = new URL(sammelUrl(getSiteUrl(requestTo(PRODUCTION)), 'campaign', '7'));
  expect(link.origin).toBe(PRODUCTION);
  expect(link.pathname).toBe('/mitgliederbereich/sammelbestellungen');
});
