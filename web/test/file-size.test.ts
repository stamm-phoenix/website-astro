import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import CEILINGS from './fixtures/large-files.json';

/**
 * Keeps files small (AGENTS.md, "File size"): split a file before it passes about 400 lines; above
 * 500 this test fails. `large-files.json` lists the files that were longer when the rule was
 * introduced, with their length rounded up to the next 50. Such a file may not outgrow its
 * number: put new code into a new module. Lower the number or remove the entry when a file shrinks,
 * and never raise it or add one to get this test green.
 */
const LIMIT = 500;
const ROOT = resolve(import.meta.dirname, '../..');
const ceilings: Record<string, number> = CEILINGS;

function lines(file: string): number {
  return readFileSync(join(ROOT, file), 'utf8').split('\n').length - 1;
}

const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'web', 'api', 'app'],
  { cwd: ROOT, encoding: 'utf8' }
)
  .split('\n')
  .filter((file) => /\.(ts|svelte|astro|mjs|css)$/.test(file) && existsSync(join(ROOT, file)));

test('no file grows beyond its limit', () => {
  assert.ok(files.length > 2000);
  const tooLong = files
    .map((file) => ({ file, lines: lines(file), limit: ceilings[file] ?? LIMIT }))
    .filter((entry) => entry.lines > entry.limit);
  assert.deepEqual(tooLong, [], 'Move code into a new module named after its domain');
});

test('the list of long files names only files that are still too long', () => {
  const outdated = Object.keys(ceilings).filter(
    (file) => !existsSync(join(ROOT, file)) || lines(file) <= LIMIT
  );
  assert.deepEqual(outdated, [], 'Remove these entries from test/fixtures/large-files.json');
});
