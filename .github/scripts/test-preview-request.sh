#!/usr/bin/env bash
set -euo pipefail
parse() { jq -serf .github/scripts/preview-request.jq; }
request='{"pr":"715","mode":"preview","artifact":"container-preview-2","playwright":""}'
[[ $(parse <<<"$request") == $'number=715\nmode=preview\nartifact=container-preview-2\nplaywright=' ]]
jq '.mode="close"|.artifact=""' <<<"$request" | parse >/dev/null
jq '.playwright="https://website-astro-playwright-api---pr-13.proudfield-37525178.germanywestcentral.azurecontainerapps.io"' <<<"$request" | parse >/dev/null
for change in '.pr="1\nmode=main"' '.pr="1\n"' '.artifact="container-main-1"' '.mode="main"' '.playwright="https://unexpected.example"' '.,.'; do
  if jq "$change" <<<"$request" | parse >/dev/null; then
    echo "Accepted invalid preview request: $change" >&2
    exit 1
  fi
done
echo 'Preview request checks passed'
