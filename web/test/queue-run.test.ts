import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyQueueRuns,
  lookupQueueImageArtifact,
  lookupQueueRun,
} from '../scripts/ci/queue-run';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const RUN_ID = 43002290029;
const run = (fields: Record<string, unknown>): Record<string, unknown> => ({
  id: RUN_ID,
  event: 'merge_group',
  head_sha: SHA,
  head_branch: `gh-readonly-queue/main/pr-12-${OTHER}`,
  status: 'completed',
  conclusion: 'success',
  ...fields,
});
const body = (...runs: Record<string, unknown>[]): unknown => ({ workflow_runs: runs });

test('only a successful queue run for exactly this commit counts as tested', () => {
  assert.deepEqual(classifyQueueRuns(body(run({})), SHA), { state: 'tested', runId: RUN_ID });
  assert.deepEqual(classifyQueueRuns(body(run({ id: 1, conclusion: 'failure' }), run({})), SHA), {
    state: 'tested',
    runId: RUN_ID,
  });
  assert.deepEqual(classifyQueueRuns(body(), SHA), { state: 'untested' });
  for (const fields of [
    { conclusion: 'failure' },
    { conclusion: 'cancelled' },
    { head_sha: OTHER },
    { event: 'push' },
    { event: 'pull_request' },
    { head_branch: 'main' },
    { head_branch: `gh-readonly-queue/other/pr-1-${SHA}` },
  ]) {
    assert.deepEqual(
      classifyQueueRuns(body(run(fields)), SHA),
      { state: 'untested' },
      JSON.stringify(fields)
    );
  }
});

test('only a positive safe integer run ID is returned for artifact reuse', () => {
  for (const id of [undefined, '123', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(classifyQueueRuns(body(run({ id })), SHA), { state: 'tested' });
  }
  assert.deepEqual(classifyQueueRuns(body(run({ id: '123' }), run({})), SHA), {
    state: 'tested',
    runId: RUN_ID,
  });
});

test('a queue run that is still running is pending, an odd answer unknown', () => {
  assert.deepEqual(classifyQueueRuns(body(run({ status: 'in_progress', conclusion: null })), SHA), {
    state: 'pending',
  });
  for (const answer of [null, 'text', {}, { workflow_runs: 'x' }]) {
    assert.deepEqual(classifyQueueRuns(answer, SHA), { state: 'unknown' }, JSON.stringify(answer));
  }
});

const ENV = { GH_TOKEN: 'token', GITHUB_REPOSITORY: 'org/repo', GITHUB_SHA: SHA };
const answer = (status: number, json: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(json), { status })) as unknown as typeof fetch;
const quiet = { log: (): void => undefined, wait: async (): Promise<void> => undefined };

test('the lookup asks for queue runs of this commit and fails safe', async () => {
  let url = '';
  const fetchFn = (async (input: string | URL | Request) => {
    url = String(input);
    return new Response(JSON.stringify(body(run({}))));
  }) as unknown as typeof fetch;
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: fetchFn }), {
    state: 'tested',
    runId: RUN_ID,
  });
  assert.match(
    url,
    /\/repos\/org\/repo\/actions\/workflows\/azure-static-web-apps-[^/]+\.yml\/runs\?/
  );
  assert.match(url, new RegExp(`event=merge_group&head_sha=${SHA}`));

  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: answer(200, body()) }), {
    state: 'untested',
  });
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: answer(403, {}) }), {
    state: 'unknown',
  });
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: answer(200, 'x') }), {
    state: 'unknown',
  });
  const failing = (async () => {
    throw new Error('network');
  }) as unknown as typeof fetch;
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: failing }), { state: 'unknown' });
  for (const missing of ['GH_TOKEN', 'GITHUB_REPOSITORY', 'GITHUB_SHA']) {
    const env = { ...ENV, [missing]: '' };
    assert.deepEqual(
      await lookupQueueRun(env, { ...quiet, fetch: failing }),
      { state: 'unknown' },
      missing
    );
  }
});

test('the lookup waits for a running queue run, then gives up as untested', async () => {
  const answers = [
    body(run({ status: 'in_progress', conclusion: null })),
    body(run({ status: 'in_progress', conclusion: null })),
    body(run({})),
  ];
  let calls = 0;
  const fetchFn = (async () =>
    new Response(JSON.stringify(answers[calls++]))) as unknown as typeof fetch;
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: fetchFn }), {
    state: 'tested',
    runId: RUN_ID,
  });
  assert.equal(calls, 3);

  const running = answer(200, body(run({ status: 'queued', conclusion: null })));
  assert.deepEqual(await lookupQueueRun(ENV, { ...quiet, fetch: running, attempts: 3 }), {
    state: 'untested',
  });
});

test('the image lookup accepts only the unique live artifact of the verified queue run', async () => {
  const valid = {
    id: 12345,
    name: `queue-dev-${SHA}`,
    expired: false,
    workflow_run: { id: RUN_ID, head_sha: SHA },
  };
  let endpoint = '';
  let auth = '';
  const fetchFn = (async (input: string | URL | Request, request?: RequestInit) => {
    endpoint = String(input);
    auth = new Headers(request?.headers).get('Authorization') ?? '';
    return Response.json({ total_count: 1, artifacts: [valid] });
  }) as unknown as typeof fetch;
  assert.equal(await lookupQueueImageArtifact(ENV, RUN_ID, { ...quiet, fetch: fetchFn }), 12345);
  assert.equal(
    endpoint,
    `https://api.github.com/repos/org/repo/actions/runs/${RUN_ID}/artifacts?name=queue-dev-${SHA}`
  );
  assert.equal(auth, 'Bearer token');

  for (const fields of [
    { expired: true },
    { expired: undefined },
    { name: `queue-dev-${OTHER}` },
    { workflow_run: { id: RUN_ID, head_sha: OTHER } },
    { workflow_run: { id: RUN_ID + 1, head_sha: SHA } },
    { workflow_run: undefined },
    { id: '12345' },
    { id: 0 },
    { id: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal(
      await lookupQueueImageArtifact(ENV, RUN_ID, {
        ...quiet,
        fetch: answer(200, { total_count: 1, artifacts: [{ ...valid, ...fields }] }),
      }),
      undefined,
      JSON.stringify(fields)
    );
  }
  for (const result of [
    answer(403, {}),
    answer(200, null),
    answer(200, { total_count: 0, artifacts: [] }),
    answer(200, { total_count: 2, artifacts: [valid] }),
    answer(200, { total_count: 2, artifacts: [valid, valid] }),
    (() => Promise.reject(new Error('network'))) as typeof fetch,
  ]) {
    assert.equal(
      await lookupQueueImageArtifact(ENV, RUN_ID, { ...quiet, fetch: result }),
      undefined
    );
  }
});
