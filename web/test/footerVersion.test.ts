import assert from 'node:assert/strict';
import { test } from 'node:test';
import { footerVersion, RELEASES } from '../src/lib/releaseIndex';

test('the footer links to the displayed release even when the build has no Git metadata', () => {
  const version = RELEASES.at(-1)!.version;
  const expected = {
    label: version,
    href: `https://github.com/stamm-phoenix/website-astro/releases/tag/${version}`,
  };
  assert.deepEqual(footerVersion('0123456789'), expected);
  assert.deepEqual(footerVersion(null), expected);
});

test('before the first release the footer shows only the short build ID when available', () => {
  assert.deepEqual(footerVersion('0123456789', []), { label: '0123456', href: null });
  assert.equal(footerVersion(null, []), null);
});
