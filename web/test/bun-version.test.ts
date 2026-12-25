import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const WORKFLOWS = '.github/workflows';

test('CI and the container image use the same Bun version', () => {
  const files = [
    'app/Dockerfile',
    ...readdirSync(join(ROOT, WORKFLOWS)).map((name) => `${WORKFLOWS}/${name}`),
  ];
  const found = files.flatMap((file) =>
    [
      ...readFileSync(join(ROOT, file), 'utf8').matchAll(
        /(?:bun-version: *|bun@|oven\/bun:|bun-v)["']?(\d+\.\d+\.\d+)/g
      ),
    ].map(([, version]) => ({ file, version }))
  );
  const expected = found.find(({ file }) => file === 'app/Dockerfile')?.version;
  assert.ok(expected, 'app/Dockerfile names no Bun version');
  assert.deepEqual(
    found.filter(({ version }) => version !== expected),
    [],
    `app/Dockerfile uses Bun ${expected}`
  );
});
