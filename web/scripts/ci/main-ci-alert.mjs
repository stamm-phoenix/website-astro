const ALERT_MARKER = '<!-- main-ci-alert -->';
const BOT = 'github-actions[bot]';
const ASSIGNEE = 'hugo-berendi';
// These workflows run on main without a push.
const RELEASE_WORKFLOWS = [
  'Release erstellen',
  'Release veröffentlichen',
  'Deploy website release',
];
const CONCLUSIONS = ['failure', 'timed_out', 'success'];

function compareRuns(a, b) {
  return a.number - b.number || a.attempt - b.attempt;
}

function reportedRuns(messages) {
  const latest = new Map();
  for (const message of messages) {
    if (message.user?.login !== BOT) continue;
    const match = message.body?.match(
      /^<!-- main-ci-run:(\d+):(\d+):(\d+):(failed|recovered) -->$/m
    );
    if (!match) continue;
    const [, workflow, number, attempt, status] = match;
    const event = { number: Number(number), attempt: Number(attempt), status };
    const previous = latest.get(Number(workflow));
    if (!previous || compareRuns(event, previous) > 0) latest.set(Number(workflow), event);
  }
  return latest;
}

export async function reportMainResult(github, repo, run) {
  if (
    (run.event !== 'push' && !RELEASE_WORKFLOWS.includes(run.name)) ||
    run.head_branch !== 'main' ||
    run.head_repository?.full_name !== `${repo.owner}/${repo.repo}` ||
    !CONCLUSIONS.includes(run.conclusion)
  )
    return;

  const recovered = run.conclusion === 'success';
  const event = {
    number: run.run_number,
    attempt: run.run_attempt,
    status: recovered ? 'recovered' : 'failed',
  };
  if (!recovered) {
    // A delayed failure must not reopen an alert if this workflow is green again.
    const { data } = await github.rest.actions.listWorkflowRuns({
      ...repo,
      workflow_id: run.workflow_id,
      branch: 'main',
      event: run.event,
      status: 'success',
      per_page: 1,
    });
    const successful = data.workflow_runs[0];
    if (
      successful &&
      compareRuns({ number: successful.run_number, attempt: successful.run_attempt }, event) >= 0
    ) {
      return;
    }
  }

  const issues = github.rest.issues;
  const marker = `<!-- main-ci-run:${run.workflow_id}:${event.number}:${event.attempt}:${event.status} -->`;
  const link = `[${run.name}, Versuch ${run.run_attempt}](${run.html_url})`;
  const details = recovered
    ? `${marker}\n${link} läuft auf \`main\` wieder erfolgreich.`
    : `${marker}\n@${ASSIGNEE} ${link} ist auf \`main\` fehlgeschlagen (Commit \`${run.head_sha.slice(0, 7)}\`).`;
  const reports = await github.paginate(issues.listForRepo, {
    ...repo,
    state: 'all',
    creator: BOT,
    per_page: 100,
  });
  const issue = reports.find(
    (item) => !item.pull_request && item.user?.login === BOT && item.body?.startsWith(ALERT_MARKER)
  );
  if (!issue) {
    if (!recovered) {
      await issues.create({
        ...repo,
        title: 'CI auf main fehlgeschlagen',
        type: 'Bug',
        assignees: [ASSIGNEE],
        body: `${ALERT_MARKER}\n\n${details}`,
      });
    }
    return;
  }
  if (
    issue.assignees.some(({ login }) => login === 'welles') ||
    (recovered && issue.state === 'closed')
  )
    return;

  const target = { ...repo, issue_number: issue.number };
  const comments = await github.paginate(issues.listComments, { ...target, per_page: 100 });
  const latest = reportedRuns([issue, ...comments]);
  const previous = latest.get(run.workflow_id);
  const order = previous ? compareRuns(event, previous) : 1;
  if (order < 0) return;

  if (recovered) {
    if (!previous) return;
    if (previous.status === 'failed') {
      if (order === 0) return;
      await issues.createComment({ ...target, body: details });
      latest.set(run.workflow_id, event);
    }
    if ([...latest.values()].every((item) => item.status === 'recovered')) {
      await issues.update({ ...target, state: 'closed', state_reason: 'completed' });
    }
    return;
  }

  if (order === 0) return;
  if (!issue.assignees.some(({ login }) => login === ASSIGNEE)) {
    await issues.addAssignees({ ...target, assignees: [ASSIGNEE] });
  }
  if (issue.state === 'closed') await issues.update({ ...target, state: 'open' });
  await issues.createComment({ ...target, body: details });
}
