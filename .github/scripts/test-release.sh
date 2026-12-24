#!/usr/bin/env bash
# No network, tags or cloud credentials required.
set -euo pipefail
export RUNNER_TEMP; RUNNER_TEMP=$(mktemp -d)
trap 'rm -rf "$RUNNER_TEMP"' EXIT
export GITHUB_REPOSITORY=example/site GITHUB_OUTPUT="$RUNNER_TEMP/outputs"
export sha; sha=$(printf '%040d' 1)
export image; image=websiteastroacr.azurecr.io/stamm-phoenix-web@sha256:$(printf '%064d' 1)
git() {
  case "$1" in
    rev-parse) echo "$sha";;
    merge-base) [[ $2 == --is-ancestor && $3 == "$sha" && $4 == origin/main && $scenario != off-branch ]];;
    *) exit 2;;
  esac
}
gh() {
  case "$2" in
    */releases/tags/*) echo '{"tag_name":"2026.12.12.1","id":123,"draft":false,"prerelease":false,"published_at":"2026-12-12"}';;
    */actions/runs\?*)
      local event=push path=.github/workflows/website.yml
      if [[ $scenario == pr ]]; then event=pull_request; fi
      if [[ $scenario == former-name ]]; then path=.github/workflows/azure-static-web-apps-zealous-water-04f606303.yml; fi
      if [[ $scenario == other-workflow ]]; then path=.github/workflows/containers.yml; fi
      jq -n --arg event "$event" --arg path "$path" --arg sha "$sha" '{workflow_runs:[{id:7,path:$path,head_branch:"main",head_sha:$sha,event:$event,conclusion:"success"}]}' ;;
    */runs/7/artifacts*) jq -n --arg sha "$sha" --arg scenario "$scenario" '{artifacts:[{id:8,name:("candidate-"+$sha+"-1"),expired:($scenario=="expired")}]}' ;;
    */artifacts/8/zip) echo fixture;;
    *) exit 2;;
  esac
}
unzip() {
  local commit=$sha digest=$image
  if [[ $scenario == mismatch ]]; then commit=other; fi
  if [[ $scenario == mutable ]]; then digest=websiteastroacr.azurecr.io/stamm-phoenix-web:latest; fi
  jq -n --arg commit "$commit" --arg image "$digest" '{commit:$commit,image:$image}'
}
export -f git gh unzip
export scenario=ok
script=.github/scripts/release-candidate.sh
"$script" 2026.12.12.1
grep -Fxq "commit=$sha" "$GITHUB_OUTPUT"
grep -Fxq "image=$image" "$GITHUB_OUTPUT"
scenario=former-name "$script" 2026.12.12.1
for scenario in off-branch pr other-workflow expired mismatch mutable; do
  if "$script" 2026.12.12.1; then echo "Unexpected promotion: $scenario"; exit 1; fi
done
if "$script" main; then exit 1; fi
echo 'Release selection checks passed'
