import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ogImageHtml } from '../scripts/og-image.ts';

test('the OG image embeds both fonts as WOFF2', () => {
  const fonts = [...ogImageHtml.matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)];
  assert.equal(fonts.length, 2);
  for (const [, base64] of fonts) {
    assert.equal(Buffer.from(base64, 'base64').toString('ascii', 0, 4), 'wOF2');
  }
});
