/**
 * Prints the jobs a run needs as `$GITHUB_OUTPUT` lines (see `job-plan.ts`), and the reason on
 * stderr. Used by the job `plan` of the main workflow.
 *
 * `bun scripts/ci/plan-jobs.ts <event> [<base>]` compares the checkout with `<base>` (in CI the
 * first parent of the merge commit, `HEAD^1`). On a push it asks the GitHub API whether the merge
 * queue tested the commit (`queue-run.ts`, needs `GH_TOKEN`). With ACA releases enabled, a verified
 * image artifact allows main to skip its website build. Without an artifact, main builds as usual.
 */
import { resolve } from 'node:path';
import { readChangedFiles } from './changed-files';
import { formatPlan, planJobs } from './job-plan';
import type { JobPlan } from './job-plan';
import { lookupQueueImageArtifact, lookupQueueRun } from './queue-run';

const [event = '', base] = process.argv.slice(2);
let plan: JobPlan;
let queueRunId: number | undefined;
let queueImageId: number | undefined;
try {
  const changed =
    event === 'pull_request' && base ? readChangedFiles(resolve('..'), base).files : undefined;
  const queue = event === 'push' ? await lookupQueueRun(process.env) : undefined;
  plan = planJobs(event, changed, queue?.state);
  queueRunId = queue?.runId;
  if (queueRunId !== undefined && process.env.ACA_RELEASES === 'true') {
    queueImageId = await lookupQueueImageArtifact(process.env, queueRunId);
  }
} catch (error) {
  plan = planJobs('', undefined);
  queueRunId = undefined;
  plan.reason = `plan failed: ${String(error)}`;
}
process.stdout.write(formatPlan(queueImageId === undefined ? plan : { ...plan, web: false }));
process.stdout.write(`queue_run_id=${queueRunId ?? ''}\nqueue_image_id=${queueImageId ?? ''}\n`);
console.error(`Plan: ${plan.reason}`);
