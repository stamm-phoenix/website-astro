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

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export tmp GITHUB_REPOSITORY=org/repo GITHUB_OUTPUT="$tmp/out"
export RUN=55 ATTEMPT=1 PR=722 TRIES=0
export HEAD; HEAD=$(printf '%040d' 1)
gh() {
  case "$*" in
    'api repos/org/repo/actions/runs/55/artifacts?name=isolated-preview-1 --jq .total_count')
      echo call >> "$tmp/calls"
      if [[ -f $tmp/unavailable ]]; then rm "$tmp/unavailable"; return 1; fi
      if (( $(wc -l < "$tmp/calls") >= ready )); then echo 1; else echo 0; fi ;;
    'api --paginate repos/org/repo/issues/722/comments?per_page=100') cat "$tmp/comments" ;;
    *) exit 2 ;;
  esac
}
sleep() { :; }
export -f gh sleep
find=.github/scripts/find-preview-request.sh
found() { [[ -f $GITHUB_OUTPUT && $(cat "$GITHUB_OUTPUT") == found=true ]]; }
reset() { rm -f "$tmp/calls" "$GITHUB_OUTPUT"; }
# The request appears while the tests are running.
ready=3 TRIES=5 bash "$find"; found; [[ $(wc -l < "$tmp/calls") == 3 ]]; reset
ready=9 TRIES=2 bash "$find" >/dev/null; if found; then exit 1; fi; reset
# One failed API call is retried. Without retries it must not look like a missing request.
touch "$tmp/unavailable"; ready=1 TRIES=1 bash "$find"; found; reset
touch "$tmp/unavailable"; if ready=1 bash "$find"; then exit 1; fi; reset
if RUN='55/../1' ready=1 bash "$find" 2>/dev/null; then exit 1; fi

published() { bash .github/scripts/preview-published.sh; }
comment() { jq -nc --arg login "$1" --arg body "$2" '[{user:{login:$login},body:$body}]'; }
body=$'<!-- preview-url -->\n### Vorschau\n\n[Leitendenbereich öffnen](https://x.example/leitendenbereich)\n\nCommit: '
{ echo '[]'; comment 'github-actions[bot]' "$body$HEAD"; } > "$tmp/comments"
published
for other in "$(comment 'github-actions[bot]' "$body$(printf '%040d' 2)")" \
  "$(comment someone "$body$HEAD")" '[]' \
  "$(comment 'github-actions[bot]' $'<!-- preview-url -->\n### Vorschau\n\nDie Vorschau wurde entfernt.')"; do
  echo "$other" > "$tmp/comments"
  if published; then echo "Accepted as published: $other" >&2; exit 1; fi
done
echo 'Preview request checks passed'
