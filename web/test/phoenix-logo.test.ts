import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { optimizeSvg } from '../integrations/optimizeSvg';
import { PHOENIX_LOGO } from '../src/lib/phoenixLayers';

// The easter egg of the start page splits the logo as it is served, i.e. after SVGO.
test('served phoenix logo still has the shapes the easter egg splits', () => {
  const source = readFileSync(
    new URL('../public/Logo_Phoenix_Neu_Vector.svg', import.meta.url),
    'utf8'
  );
  const optimized = optimizeSvg(source);
  const served = Buffer.byteLength(optimized) < Buffer.byteLength(source) ? optimized : source;

  assert.match(served, new RegExp(`viewBox="${PHOENIX_LOGO.viewBox}"`));
  const withoutClip = served.replace(/<clipPath[\s\S]*?<\/clipPath>/g, '');
  assert.equal(withoutClip.match(/<(path|circle)\b/g)?.length, PHOENIX_LOGO.shapes);
  for (const color of PHOENIX_LOGO.colors) assert.ok(served.includes(`"${color}"`), color);
});
