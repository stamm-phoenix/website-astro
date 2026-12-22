#!/usr/bin/env bash
# The finished run repeats the request that was published while its tests were running. The PR
# comment names the commit that is live; it is written only after a successful publication.
set -euo pipefail
[[ $PR =~ ^[1-9][0-9]{0,5}$ && $HEAD =~ ^[a-f0-9]{40}$ ]]
gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$PR/comments?per_page=100" |
  jq -es --arg head "$HEAD" 'any(.[][]; .user.login=="github-actions[bot]" and
    (.body | startswith("<!-- preview-url -->") and endswith("Commit: " + $head)))' >/dev/null
