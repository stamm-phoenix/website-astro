import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../scripts/ci/prepare-browser-tests.sh', import.meta.url));

function prepare(browser: string, install: number, build: number): number | null {
  const result = spawnSync('bash', [
    '-c',
    `
      BROWSER="$2"
      bunx() { [[ "$4" == "$BROWSER" ]] || return 3; return ${install}; }
      bun() { return ${build}; }
      source "$1"
    `,
    'test',
    script,
    browser,
  ]);
  return result.status;
}

test('browser preparation requires both the selected engine and the mock build', () => {
  assert.equal(prepare('chromium', 0, 0), 0);
  assert.equal(prepare('webkit', 0, 0), 0);
  assert.equal(prepare('chromium', 4, 0), 4);
  assert.equal(prepare('webkit', 0, 2), 2);
  assert.equal(prepare('unknown', 0, 0), 1);
});
