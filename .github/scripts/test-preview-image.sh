#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GITHUB_OUTPUT="$tmp/out" GITHUB_ENV="$tmp/env" RUNNER_TEMP="$tmp"
export PR=811 MODE=preview ARTIFACT_ID=123 HEAD=abc GITHUB_REPOSITORY=org/repo
export RUN=55 ARTIFACT=container-preview-1 TRIES=0
export DIGEST
DIGEST=sha256:$(printf '%064d' 1)
gh() {
  if [[ -f $RUNNER_TEMP/unavailable ]]; then
    rm "$RUNNER_TEMP/unavailable"
    echo 456
    return 1
  fi
  case "$2" in
    repos/org/repo/actions/runs/55/artifacts?name=container-preview-1) echo 123 ;;
    repos/org/repo/pulls/811) echo '{"state":"open","head":{"repo":{"full_name":"org/repo"},"sha":"abc"},"base":{"ref":"main"},"labels":[{"name":"preview"}]}' ;;
    *) exit 2 ;;
  esac
}
az() {
  if [[ $* == 'acr login -n stammphoenixpreviewacr' ]]; then return 0; fi
  [[ $* == 'acr repository show -n stammphoenixpreviewacr --image website:pr-811-artifact-123 --query digest -o tsv' ]] || exit 2
  [[ -f $RUNNER_TEMP/pushed ]] || return 1
  echo "$DIGEST"
}
docker() {
  case "$*" in
    'load -i '*|'tag website:build stammphoenixpreviewacr.azurecr.io/website:pr-811-artifact-123') ;;
    'push stammphoenixpreviewacr.azurecr.io/website:pr-811-artifact-123') touch "$RUNNER_TEMP/pushed" ;;
    *) exit 2 ;;
  esac
}
export -f az docker gh
script=.github/scripts/preview-image.sh
touch "$tmp/unavailable"
if bash .github/scripts/find-preview-image.sh; then exit 1; fi
[[ ! -e $GITHUB_OUTPUT ]]
touch "$tmp/unavailable"
TRIES=1 bash .github/scripts/find-preview-image.sh
[[ $(cat "$GITHUB_OUTPUT") == id=123 ]]
grep -qx 'id=123' "$GITHUB_OUTPUT"
bash "$script" lookup
[[ ! -e $GITHUB_ENV ]]
bash "$script" push
grep -qx "IMAGE=stammphoenixpreviewacr.azurecr.io/website@$DIGEST" "$GITHUB_ENV"
rm "$GITHUB_ENV"
bash "$script" lookup
grep -qx 'found=true' "$GITHUB_OUTPUT"
grep -qx "IMAGE=stammphoenixpreviewacr.azurecr.io/website@$DIGEST" "$GITHUB_ENV"
if ARTIFACT_ID=invalid bash "$script" push; then exit 1; fi
