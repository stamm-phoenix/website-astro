import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closedPreviews } from '../scripts/ci/preview-cleanup.mjs';

const repo = { owner: 'example', repo: 'site' };
const github = {
  rest: {
    pulls: {
      get: async ({ pull_number }) => {
        if (pull_number === 3) throw Object.assign(new Error('Missing PR'), { status: 404 });
        if (pull_number === 4) throw Object.assign(new Error('Forbidden'), { status: 403 });
        return { data: { state: pull_number === 1 ? 'closed' : 'open' } };
      },
    },
  },
};

test('only resources of confirmed closed PRs enter the cleanup matrix', async () => {
  assert.deepEqual(await closedPreviews(github, repo, ['1', '2', '3']), ['1']);
  await assert.rejects(closedPreviews(github, repo, ['01']), /Invalid preview number/);
  await assert.rejects(closedPreviews(github, repo, ['1', '4']), /Forbidden/);
});
