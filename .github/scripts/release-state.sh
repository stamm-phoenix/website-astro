#!/usr/bin/env bash
# The serving revision, not the last attempted deployment, owns the release pointer.
set -euo pipefail
args=(-n stamm-phoenix-web -g "${RESOURCE_GROUP:?}" --only-show-errors)
rev=$(az containerapp ingress traffic show "${args[@]}" -o json | jq -er '.[] | select(.weight==100 and .latestRevision!=true) | .revisionName')
[[ $rev == stamm-phoenix-web--* && $rev != stamm-phoenix-web--pr* ]]
env=$(az containerapp revision show "${args[@]}" --revision "$rev" -o json |
  jq -ec '.properties.template.containers[0].env | map({key:.name,value:.value}) | from_entries')
commit=$(jq -er .RELEASE_COMMIT <<<"$env")
[[ $commit =~ ^[a-f0-9]{40}$ ]]
case ${1:?} in
  verify) [[ $commit == "${2:?}" ]] || { echo 'Release changed during content build; refusing stale image.' >&2; exit 1; };;
  monitor)
    [[ $commit == "${2:?}" ]]
    latest=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)
    [[ $(jq -er .RELEASE_BASE <<<"$env") == "$latest" ]] || {
      echo "::error::Newest release has not reached the serving revision."; exit 1
    };;
  show) echo "$commit";;
  *) exit 2;;
esac
