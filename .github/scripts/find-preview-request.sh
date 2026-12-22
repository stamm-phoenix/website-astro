#!/usr/bin/env bash
# Finds the preview request of a CI run. While the run is active, waits up to TRIES * 5 s for it.
set -euo pipefail
[[ $RUN =~ ^[1-9][0-9]*$ && $ATTEMPT =~ ^[1-9][0-9]*$ && $HEAD =~ ^[a-f0-9]{40}$ ]]
name=isolated-preview-$ATTEMPT
for ((i=0; i<=TRIES; i++)); do
  if count=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN/artifacts?name=$name" --jq .total_count); then
    if [[ $count == 1 ]]; then
      echo 'found=true' >> "$GITHUB_OUTPUT"
      exit 0
    fi
  elif (( i == TRIES )); then
    exit 1
  fi
  if (( i < TRIES )); then sleep 5; fi
done
echo "::notice::Run $RUN has no preview request."
