import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatPlan, planJobs } from '../scripts/ci/job-plan';
import type { JobPlan } from '../scripts/ci/job-plan';

const jobs = (plan: JobPlan): Omit<JobPlan, 'reason'> => ({
  web: plan.web,
  api_tests: plan.api_tests,
  api_package: plan.api_package,
  browser: plan.browser,
  preview: plan.preview,
  queue_tested: plan.queue_tested,
});
const ALL = {
  web: true,
  api_tests: true,
  api_package: true,
  browser: true,
  preview: true,
  queue_tested: false,
};
const NONE = {
  web: false,
  api_tests: false,
  api_package: false,
  browser: false,
  preview: false,
  queue_tested: false,
};
const WEB = { ...ALL, api_tests: false, api_package: false };
// Website build with live content and the API package for the deploy, no tests
const QUEUE_TESTED = { ...NONE, web: true, queue_tested: true };

test('runs everything for every event but a pull request', () => {
  for (const event of ['push', 'merge_group', 'workflow_dispatch', '']) {
    assert.deepEqual(jobs(planJobs(event, ['docs/readme.md'])), ALL, event);
  }
});

test('runs everything when the diff is unreadable or empty', () => {
  assert.deepEqual(jobs(planJobs('pull_request', undefined)), ALL);
  assert.deepEqual(jobs(planJobs('pull_request', [])), ALL);
});

test('runs everything when a file changes how CI builds', () => {
  for (const file of [
    '.github/workflows/browser-tests.yml',
    '.github/actions/swa-upload/action.yml',
    'package.json',
    'web/package.json',
    'api/package.json',
    'web/bun.lock',
    'api/bun.lock',
    'flake.nix',
    'flake.lock',
    'scripts/package-swa-api.sh',
  ]) {
    assert.deepEqual(jobs(planJobs('pull_request', ['docs/a.md', file])), ALL, file);
  }
});

test('skips everything for documentation only', () => {
  assert.deepEqual(
    jobs(
      planJobs('pull_request', [
        'docs/azure-sql.md',
        'docs/ui/bild.png',
        'AGENTS.md',
        'web/README.md',
      ])
    ),
    NONE
  );
});

test('skips the API tests and the package build without API changes', () => {
  assert.deepEqual(
    jobs(
      planJobs('pull_request', ['web/src/pages/index.astro', 'web/tests/home.spec.ts', 'docs/a.md'])
    ),
    WEB
  );
  assert.deepEqual(jobs(planJobs('pull_request', ['.gitignore'])), WEB);
});

test('a push skips the tests only when the merge queue tested its commit', () => {
  assert.deepEqual(jobs(planJobs('push', undefined, 'tested')), QUEUE_TESTED);
  assert.match(planJobs('push', undefined, 'tested').reason, /merge queue tested/);
  // No queue run (as before the queue), or the lookup failed: everything, as today
  assert.deepEqual(jobs(planJobs('push', undefined, 'untested')), ALL);
  assert.deepEqual(jobs(planJobs('push', undefined, 'unknown')), ALL);
  assert.deepEqual(jobs(planJobs('push', undefined)), ALL);
  assert.match(planJobs('push', undefined, 'unknown').reason, /lookup failed/);
  // Only a push deploys; every other event ignores a lookup result
  for (const event of ['merge_group', 'pull_request', 'workflow_dispatch']) {
    assert.equal(planJobs(event, ['web/src/x.ts'], 'tested').queue_tested, false, event);
  }
  assert.deepEqual(jobs(planJobs('merge_group', undefined, 'tested')), ALL);
});

test('runs the API and the website jobs for API changes', () => {
  for (const file of ['api/lib/config.ts', 'api/test/db.test.ts', 'infrastructure/main.bicep']) {
    assert.deepEqual(jobs(planJobs('pull_request', [file])), ALL, file);
  }
  assert.deepEqual(jobs(planJobs('pull_request', ['api/lib/config.ts', 'web/src/x.ts'])), ALL);
});

test('formats the plan for $GITHUB_OUTPUT', () => {
  assert.equal(
    formatPlan(planJobs('pull_request', ['web/src/x.ts'])),
    'web=true\napi_tests=false\napi_package=false\nbrowser=true\npreview=true\nqueue_tested=false\n'
  );
});

test('the command runs everything when the diff fails', () => {
  const run = (...args: string[]): string =>
    spawnSync(process.execPath, ['scripts/ci/plan-jobs.ts', ...args], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      // No token: a push must not ask the API in a unit test (it plans everything then)
      env: { ...process.env, GH_TOKEN: '' },
      encoding: 'utf8',
    }).stdout;
  const fallback = formatPlan(planJobs('push', undefined)) + 'queue_run_id=\nqueue_image_id=\n';
  assert.equal(run('pull_request', 'no-such-commit'), fallback);
  assert.equal(run('pull_request'), fallback);
  assert.equal(run('push'), fallback);
});

test('the command skips the website build only for a verified queue image artifact', () => {
  const sha = 'a'.repeat(40);
  const runId = 43002290029;
  const artifactId = 123456789;
  const queueRun = {
    id: runId,
    event: 'merge_group',
    head_sha: sha,
    head_branch: 'gh-readonly-queue/main/pr-12',
    status: 'completed',
    conclusion: 'success',
  };
  const artifact = {
    id: artifactId,
    name: `queue-dev-${sha}`,
    expired: false,
    workflow_run: { id: runId, head_sha: sha },
  };
  const run = (acaReleases: string, lookupResult: unknown): string => {
    const script = `
      process.argv = [process.execPath, 'scripts/ci/plan-jobs.ts', 'push'];
      globalThis.fetch = async (input) => {
        if (String(input).includes('/workflows/')) {
          return Response.json(${JSON.stringify({ workflow_runs: [queueRun] })});
        }
        if (process.env.ACA_RELEASES !== 'true') {
          throw new Error('Artifact lookup should be disabled');
        }
        return Response.json(${JSON.stringify(lookupResult)});
      };
      await import('./scripts/ci/plan-jobs.ts');
    `;
    const result = spawnSync(process.execPath, ['--eval', script], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        GH_TOKEN: 'test-token',
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_SHA: sha,
        ACA_RELEASES: acaReleases,
      },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /Artifact lookup should be disabled/);
    return result.stdout;
  };

  const found = run('true', { total_count: 1, artifacts: [artifact] });
  assert.match(found, /^queue_tested=true$/m);
  assert.match(found, /^web=false$/m);
  assert.match(found, new RegExp(`^queue_run_id=${runId}$`, 'm'));
  assert.match(found, new RegExp(`^queue_image_id=${artifactId}$`, 'm'));
  for (const output of [
    run('true', { total_count: 0, artifacts: [] }),
    run('false', { total_count: 1, artifacts: [artifact] }),
  ]) {
    assert.match(output, /^web=true$/m);
    assert.match(output, /^queue_tested=true$/m);
    assert.match(output, /^queue_image_id=$/m);
  }
});
