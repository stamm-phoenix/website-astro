import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedPlaywrightPr, playwrightPreviewUrl } from '../lib/preview-deployment';

test('a website PR names its playwright-api PR by number or link', () => {
  assert.equal(linkedPlaywrightPr('Braucht playwright-api#12.'), 12);
  assert.equal(linkedPlaywrightPr('Siehe stamm-phoenix/playwright-api#7'), 7);
  assert.equal(linkedPlaywrightPr('(https://github.com/stamm-phoenix/playwright-api/pull/31)'), 31);
  assert.equal(linkedPlaywrightPr('Nur #12 und website-astro#3'), null);
  assert.equal(linkedPlaywrightPr('my-playwright-api#4'), null);
  assert.equal(linkedPlaywrightPr(null), null);
});

test('the preview URL is the label pr-<number> of the same Container App', () => {
  assert.equal(
    playwrightPreviewUrl(
      'https://website-astro-playwright-api.proudfield-37525178.germanywestcentral.azurecontainerapps.io',
      12
    ),
    'https://website-astro-playwright-api---pr-12.proudfield-37525178.germanywestcentral.azurecontainerapps.io'
  );
});
