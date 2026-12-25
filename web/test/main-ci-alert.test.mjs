import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportMainResult } from '../scripts/ci/main-ci-alert.mjs';

const repo = { owner: 'example', repo: 'site' };
const failure = {
  id: 12,
  workflow_id: 21,
  run_number: 100,
  run_attempt: 1,
  name: 'Container checks',
  event: 'push',
  head_branch: 'main',
  head_repository: { full_name: 'example/site' },
  head_sha: '1234567890',
  html_url: 'https://github.com/example/site/actions/runs/12',
  conclusion: 'failure',
};

test('main CI failures notify Hugo once per attempt in the same issue', async () => {
  const bot = { login: 'github-actions[bot]' };
  const reports = [];
  const comments = [];
  let successfulRuns = [];
  const rest = {
    actions: { listWorkflowRuns: async () => ({ data: { workflow_runs: successfulRuns } }) },
    issues: {
      listForRepo: async () => reports,
      listComments: async () => comments,
      create: async ({ body, assignees, type }) => {
        assert.deepEqual(assignees, ['hugo-berendi']);
        assert.equal(type, 'Bug');
        reports.push({ number: 42, user: bot, body, state: 'open', assignees: [] });
      },
      update: async ({ issue_number, state }) => {
        assert.equal(issue_number, 42);
        reports[0].state = state;
      },
      addAssignees: async ({ issue_number, assignees }) => {
        assert.equal(issue_number, 42);
        reports[0].assignees.push(...assignees.map((login) => ({ login })));
      },
      createComment: async ({ issue_number, body }) => {
        assert.equal(issue_number, 42);
        comments.push({ user: bot, body });
      },
    },
  };
  const github = { rest, paginate: async (method, options) => method(options) };

  for (const ignored of [
    { event: 'pull_request' },
    { head_branch: 'other' },
    { head_repository: { full_name: 'fork/site' } },
    { conclusion: 'success' },
  ])
    await reportMainResult(github, repo, { ...failure, ...ignored });
  assert.equal(reports.length, 0);

  await reportMainResult(github, repo, {
    ...failure,
    name: 'Release veröffentlichen',
    event: 'workflow_run',
  });
  assert.match(reports.pop().body, /Release veröffentlichen/);

  await reportMainResult(github, repo, failure);
  await reportMainResult(github, repo, failure);
  assert.equal(reports.length, 1);
  assert.match(reports[0].body, /actions\/runs\/12/);
  assert.equal(comments.length, 0);

  reports[0].state = 'closed';
  const retry = { ...failure, run_attempt: 2, conclusion: 'timed_out' };
  await reportMainResult(github, repo, retry);
  await reportMainResult(github, repo, retry);
  assert.equal(reports[0].state, 'open');
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /Versuch 2/);

  reports[0].assignees = [{ login: 'welles' }];
  await reportMainResult(github, repo, { ...failure, run_number: 101 });
  assert.equal(comments.length, 1);

  reports[0].assignees = [{ login: 'hugo-berendi' }];
  const infrastructure = { ...failure, workflow_id: 22, name: 'Container infrastructure' };
  await reportMainResult(github, repo, infrastructure);
  const recovered = { ...retry, run_attempt: 3, conclusion: 'success' };
  await reportMainResult(github, repo, { ...recovered, workflow_id: 23 });
  await reportMainResult(github, repo, { ...recovered, run_attempt: 1 });
  assert.equal(comments.length, 2);
  await reportMainResult(github, repo, recovered);
  assert.equal(reports[0].state, 'open');
  await reportMainResult(github, repo, {
    ...infrastructure,
    run_number: 101,
    conclusion: 'success',
  });
  assert.equal(reports[0].state, 'closed');
  assert.equal(comments.length, 4);

  successfulRuns = [{ run_number: 102, run_attempt: 1 }];
  await reportMainResult(github, repo, { ...failure, workflow_id: 23, run_number: 101 });
  assert.equal(reports[0].state, 'closed');
  assert.equal(comments.length, 4);

  successfulRuns = [];
  const firstFailure = { ...failure, workflow_id: 24 };
  const newestFailure = { ...firstFailure, run_number: 102 };
  await reportMainResult(github, repo, firstFailure);
  await reportMainResult(github, repo, newestFailure);
  await reportMainResult(github, repo, { ...firstFailure, run_number: 101, conclusion: 'success' });
  assert.equal(reports[0].state, 'open');
  assert.equal(comments.length, 6);

  await reportMainResult(github, repo, { ...newestFailure, conclusion: 'success' });
  assert.equal(reports[0].state, 'open');
  assert.equal(comments.length, 6);

  await reportMainResult(github, repo, { ...newestFailure, run_attempt: 2, conclusion: 'success' });
  assert.equal(reports[0].state, 'closed');
  assert.equal(comments.length, 7);
});
