import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

/** Keeps the guides for agents (`AGENTS.md`) short and in step with the repository. */
const ROOT = resolve(import.meta.dirname, '../..');
const GUIDES = ['AGENTS.md', 'web/AGENTS.md', 'api/AGENTS.md', 'app/AGENTS.md'];
const MAX_ROOT_WORDS = 2300;

const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8');
const tracked = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '--', ':!.agents'],
  { cwd: ROOT, encoding: 'utf8' }
).split('\n');

test('the root guide stays short, because every session loads it', () => {
  const words = read('AGENTS.md').split(/\s+/).length;
  assert.ok(words <= MAX_ROOT_WORDS, `${words} words: move details into the guide of a folder`);
});

test('the root guide names every file in docs/', () => {
  const guide = read('AGENTS.md');
  const missing = tracked.filter((file) => /^docs\/.*\.md$/.test(file) && !guide.includes(file));
  assert.deepEqual(missing, [], 'Add them to „Docs by topic“');
});

test('files named with their folder in the guides exist', () => {
  const missing = GUIDES.flatMap((guide) =>
    [...read(guide).matchAll(/`((?:web|api|app|docs|infrastructure|\.github)\/[\w./-]+\.\w+)`/g)]
      .map(([, path]) => path)
      .filter((path) => !path.includes('NNNN') && !tracked.includes(path))
      .map((path) => `${guide}: ${path}`)
  );
  assert.deepEqual(missing, []);
});
