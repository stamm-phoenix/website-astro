import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../scripts/ci/prepare-api-tests.sh', import.meta.url));

function prepare(start: number, build: number, ready: number): number | null {
  const result = spawnSync('bash', [
    '-c',
    `
      TEST_SQL_PASSWORD=fixture
      docker() { return ${start}; }
      bun() { return ${build}; }
      node() { return 0; }
      sleep() { :; }
      timeout() { [[ "$1" == 5s ]] || return 1; return ${ready}; }
      source "$1"
    `,
    'test',
    script,
  ]);
  return result.status;
}

test('SQL setup requires a successful container, build and bounded readiness probe', () => {
  assert.equal(prepare(0, 0, 0), 0);
  assert.equal(prepare(1, 0, 0), 1);
  assert.equal(prepare(0, 2, 0), 2);
  assert.equal(prepare(0, 0, 124), 1);
});
