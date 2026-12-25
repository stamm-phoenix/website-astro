import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { LEGACY_API_BUNDLE } from '../vite/legacyCode';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const BUNDLE = relative(process.cwd(), LEGACY_API_BUNDLE);

// The build itself runs the worker (scripts/check-build.mjs); this checks that the API finds it.
describe('PDF worker of the minutes', () => {
  test('the API still starts it by this name next to its bundle', () => {
    expect(read('../api/lib/protokoll-text.ts')).toContain(
      "join(__dirname, 'protokoll-pdf-worker.js')"
    );
    expect(read('src/lib/server/functions/context.ts')).toContain(`resolve('${BUNDLE}')`);
  });
});
