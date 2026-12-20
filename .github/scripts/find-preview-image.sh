#!/usr/bin/env bash
set -euo pipefail
[[ $ARTIFACT =~ ^container-preview-[1-9][0-9]*$ ]]
for ((i=0; i<=TRIES; i++)); do
  if ! id=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN/artifacts?name=$ARTIFACT" \
    --jq 'if .total_count==1 and (.artifacts[0].expired|not) then .artifacts[0].id else empty end'); then
    if (( i == TRIES )); then exit 1; fi
    sleep 5
    continue
  fi
  if [[ $id =~ ^[1-9][0-9]*$ ]]; then
    echo "id=$id" >> "$GITHUB_OUTPUT"
    exit 0
  fi
  if (( i == TRIES )); then break; fi
  sleep 5
done
if (( TRIES == 0 )); then exit 1; fi
