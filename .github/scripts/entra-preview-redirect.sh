#!/usr/bin/env bash
# The preview registration has no production permissions or callbacks.
set -euo pipefail
[[ $PR =~ ^[1-9][0-9]{0,5}$ ]]
source .github/scripts/current-preview.sh
app=9061dde6-d6f4-4f7c-b047-54795c00f607
base="https://stamm-phoenix-pr-$PR.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io"
uri="$base/.auth/login/aad/callback"
callbacks() { az ad app show --id "$app" --query web.redirectUris -o json; }
case $MODE in
  preview) filter='. + [$uri] | unique';;
  close) filter='map(select(. != $uri))';;
  *) exit 2;;
esac
current=$(callbacks)
next=$(jq -c --arg uri "$uri" "$filter" <<<"$current")
if ! jq -e --argjson next "$next" 'sort==($next|sort)' <<<"$current" >/dev/null; then
  az rest --method PATCH --url https://graph.microsoft.com/v1.0/applications/3f8aac4f-9c77-4649-96d9-0df0228ae78c \
    --body "$(jq -nc --argjson urls "$next" '{web:{redirectUris:$urls}}')" -o none
  for attempt in {1..10}; do
    if callbacks | jq -e --argjson next "$next" 'sort==($next|sort)' >/dev/null; then break; fi
    if [[ $attempt == 10 ]]; then exit 1; fi
    sleep 3
  done
fi
if [[ $MODE == preview ]]; then
  echo "[Container-Preview]($base/)" >> "$GITHUB_STEP_SUMMARY"
fi
