import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  AFFECTED_TARGET_SECONDS,
  CHROMIUM_WORKERS,
  MAX_SHARDS,
  TARGET_SECONDS,
  browserMatrix,
  fallbackSeconds,
  parseDurations,
  parseTestCounts,
  withDurations,
} from '../scripts/ci/browser-matrix';
import { estimateWallSeconds } from '../scripts/ci/browser-shards';
import type { TestGroup } from '../scripts/ci/browser-shards';

const durationsFile = readFileSync(
  new URL('../scripts/ci/browser-durations.tsv', import.meta.url),
  'utf8'
);
const group = (project: string, file: string, seconds: number, tests?: number): TestGroup => ({
  project,
  file,
  seconds,
  ...(tests === undefined ? {} : { tests }),
});
const lines = (tests: string): string[] => tests.split('\n');
const groupsOf = (tests: string): TestGroup[] =>
  lines(tests).map((line) => {
    const [, project, file] = /^\[(.+)\] > (.+)$/.exec(line) ?? [];
    return group(project, file, 0);
  });

describe('browser test matrix', () => {
  test('one spec in two projects starts one Chromium job and no WebKit job', () => {
    const { include } = browserMatrix([
      group('desktop', 'belege.spec.ts', 50),
      group('mobile', 'belege.spec.ts', 40),
    ]);
    assert.equal(include.length, 1);
    assert.equal(include[0].browser, 'chromium');
    assert.equal(include[0].name, '1/1');
    assert.deepEqual(lines(include[0].tests), [
      '[desktop] > belege.spec.ts',
      '[mobile] > belege.spec.ts',
    ]);
  });

  test('an empty selection starts no job', () => {
    assert.deepEqual(browserMatrix([]), { include: [] });
  });

  test('WebKit runs only when one of its specs is selected', () => {
    const { include } = browserMatrix([group('webkit-tablet', 'theme.spec.ts', 20, 2)]);
    assert.equal(include[0].wall, 10);
    assert.deepEqual(
      include.map((job) => [job.name, job.browser, job.workers, job.args, job.tests]),
      [
        [
          'WebKit',
          'webkit',
          2,
          '--project=webkit-tablet --test-list=test-results/shard.txt',
          '[webkit-tablet] > theme.spec.ts',
        ],
      ]
    );
  });

  test('a large selection gets as few shards as stay within the target, each file once', () => {
    const groups = Array.from({ length: 40 }, (_, i) => group('desktop', `${i}.spec.ts`, 50, 10));
    const { include } = browserMatrix(groups);
    // The workers of a shard share the tests of as many files as fit into the target
    const perShard = Math.floor((CHROMIUM_WORKERS * TARGET_SECONDS) / 50);
    const count = Math.ceil(40 / perShard);
    assert.ok(count > 1);
    assert.equal(include.length, count);
    assert.deepEqual(
      include.map((job) => job.name),
      Array.from({ length: count }, (_, i) => `${i + 1}/${count}`)
    );
    assert.equal(new Set(include.map((job) => job.group)).size, count);
    const listed = include.flatMap((job) => lines(job.tests)).sort();
    assert.deepEqual(listed, groups.map((g) => `[desktop] > ${g.file}`).sort());
    assert.ok(include.every((job) => job.wall <= TARGET_SECONDS));
  });

  test('the full suite stays within the target, with fewer than the most shards', () => {
    const durations = parseDurations(durationsFile);
    const counts = parseTestCounts(durationsFile);
    assert.equal(counts.size, durations.size);
    const all = [...durations.keys()].map((key) => {
      const [project, file] = key.split('/');
      return { project, file };
    });
    const { include } = browserMatrix(withDurations(all, durations, counts));
    const chromium = include.filter((job) => job.browser === 'chromium');
    assert.ok(chromium.length > 1 && chromium.length < MAX_SHARDS);
    assert.equal(include.filter((job) => job.browser === 'webkit').length, 1);
    assert.equal(include.flatMap((job) => lines(job.tests)).length, all.length);
    for (const job of chromium) {
      const shard = withDurations(groupsOf(job.tests), durations, counts);
      assert.ok(
        estimateWallSeconds(shard, CHROMIUM_WORKERS) <= TARGET_SECONDS,
        `${job.name} takes ${job.wall} s`
      );
    }
  });

  test('the affected-only target starts more Chromium shards with the same tests', () => {
    const groups = Array.from({ length: 10 }, (_, i) => group('desktop', `${i}.spec.ts`, 22, 4));
    groups.push(group('webkit-tablet', 'theme.spec.ts', 20));
    const full = browserMatrix(groups).include;
    const affected = browserMatrix(groups, AFFECTED_TARGET_SECONDS).include;

    assert.equal(full.filter((job) => job.browser === 'chromium').length, 1);
    assert.equal(affected.filter((job) => job.browser === 'chromium').length, 2);
    assert.ok(affected.every((job) => job.wall <= AFFECTED_TARGET_SECONDS));
    assert.deepEqual(
      affected.flatMap((job) => lines(job.tests)).sort(),
      full.flatMap((job) => lines(job.tests)).sort()
    );
    assert.deepEqual(
      affected.find((job) => job.browser === 'webkit'),
      full.find((job) => job.browser === 'webkit')
    );
  });

  test('each file longer than the target gets a shard of its own', () => {
    const { include } = browserMatrix(
      Array.from({ length: 6 }, (_, i) => group('desktop', `${i}.spec.ts`, 200))
    );
    assert.equal(include.length, 6);
    assert.ok(include.every((job) => lines(job.tests).length === 1 && job.wall === 200));
  });

  test('never starts more than the most shards', () => {
    const groups = Array.from({ length: 100 }, (_, i) => group('desktop', `${i}.spec.ts`, 200));
    const { include } = browserMatrix(groups);
    assert.equal(include.length, MAX_SHARDS);
    assert.equal(include.flatMap((job) => lines(job.tests)).length, 100);
  });

  test('a spec without a known duration uses the median', () => {
    const durations = parseDurations(
      'desktop\ta.spec.ts\t10\ndesktop\tb.spec.ts\t30\nmobile\ta.spec.ts\t90\n'
    );
    assert.equal(fallbackSeconds(durations), 30);
    assert.deepEqual(
      withDurations(
        [
          { project: 'desktop', file: 'a.spec.ts' },
          { project: 'desktop', file: 'new.spec.ts' },
        ],
        durations
      ),
      [group('desktop', 'a.spec.ts', 10), group('desktop', 'new.spec.ts', 30)]
    );
    assert.equal(fallbackSeconds(new Map()), 30);
    // Counted tests of the run come before the measured ones
    assert.deepEqual(
      withDurations(
        [
          { project: 'desktop', file: 'a.spec.ts', tests: 4 },
          { project: 'desktop', file: 'b.spec.ts' },
        ],
        durations,
        parseTestCounts('desktop\ta.spec.ts\t10\t2\ndesktop\tb.spec.ts\t30\t3\n')
      ).map((g) => g.tests),
      [4, 3]
    );
  });
});
