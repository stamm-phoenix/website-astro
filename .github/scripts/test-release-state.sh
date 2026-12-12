#!/usr/bin/env bash
set -euo pipefail
export RESOURCE_GROUP=example GITHUB_REPOSITORY=example/site
export baseline=2026.12.12.2
export commit
commit=$(printf '%040d' 1)
az() {
  case "$*" in
    'containerapp ingress traffic show '*) echo '[{"revisionName":"stamm-phoenix-web--r1","weight":100}]';;
    'containerapp revision show '*) jq -n --arg commit "$commit" --arg version "$baseline" \
      '{properties:{template:{containers:[{env:[{name:"RELEASE_COMMIT",value:$commit},{name:"RELEASE_BASE",value:$version}]}]}}}';;
    *) exit 2;;
  esac
}
gh() { echo "$latest"; }
export -f az gh
export latest=$baseline
script=.github/scripts/release-state.sh
"$script" monitor "$commit"
"$script" verify "$commit"
if "$script" verify "$(printf '%040d' 2)" >/dev/null 2>&1; then exit 1; fi
latest=2026.12.12.3
if "$script" monitor "$commit" >/dev/null 2>&1; then exit 1; fi
# A deliberate rollback pins the old commit against the newest published version.
baseline=$latest
"$script" monitor "$commit"
echo 'Release drift and stale content checks passed'
