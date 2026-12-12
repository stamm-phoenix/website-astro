#!/usr/bin/env bash
# Exercise the release queue without Azure credentials.
set -euo pipefail
export RESOURCE_GROUP=test GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1
export IMAGE="websiteastroacr.azurecr.io/stamm-phoenix-web@sha256:$(printf '%064d' 1)"
export state; state=$(mktemp -d); trap 'rm -rf "$state"' EXIT
export prefix=stamm-phoenix-web--
cat > "$state/traffic" <<JSON
[{"revisionName":"${prefix}old","weight":100},{"revisionName":"${prefix}keep","label":"fallback"}]
JSON
az() {
  echo "$*" >> "$state/log"
  case "$*" in
    'containerapp ingress traffic show '*) cat "$state/traffic";;
    'containerapp ingress traffic set '*)
      jq '.[0].revisionName="stamm-phoenix-web--r123-1"' "$state/traffic" > "$state/next"; mv "$state/next" "$state/traffic";;
    'containerapp revision show '*)
      local env='[{"name":"SESSION_SECRET","secretRef":"session-secret"},{"name":"PORT","value":"3000"}]'
      if [[ $* == *--pr12-r123-1* ]]; then
        env='[{"name":"SESSION_SECRET","secretRef":"preview-session-secret"},{"name":"PREVIEW_DATABASE","value":"website-pr-12"},{"name":"PREVIEW_CONTAINER","value":"pr-12"}]'
      fi
      jq -n --arg image "$IMAGE" --argjson env "$env" '{properties:{healthState:"Healthy",template:{containers:[{image:$image,env:$env}]}}}';;
    'containerapp revision list '*) printf '%s\n' "${prefix}"{old,keep,pr12-old,pr123-old,pr12-r123-1,r123-1};;
    'containerapp revision label add '*)
      jq '.+[{revisionName:"stamm-phoenix-web--pr12-r123-1",label:"pr-12"}]' "$state/traffic" > "$state/next"; mv "$state/next" "$state/traffic";;
    'containerapp revision deactivate '*|'containerapp update '*|'containerapp job update '*|'containerapp revision label remove '*) :;;
    *) exit 2;;
  esac
}
export -f az
script=.github/scripts/container-app.sh
$script preview 12
grep -q 'update .*PORT=3000 SESSION_SECRET=secretref:preview-session-secret PREVIEW_DATABASE=website-pr-12 PREVIEW_CONTAINER=pr-12' "$state/log"
[[ $(grep -c 'revision deactivate' "$state/log") == 1 ]]
grep -q 'deactivate .*--pr12-old ' "$state/log"
if grep -Eq 'job update|traffic set' "$state/log"; then exit 1; fi
: > "$state/log"
RELEASE_COMMIT=$(printf "%040d" 2) RELEASE_BASE=2026.12.12.2 "$script" main
grep -q "RELEASE_COMMIT=$(printf "%040d" 2) RELEASE_BASE=2026.12.12.2" "$state/log"
grep -q 'update .*PORT=3000 .*SESSION_SECRET=secretref:session-secret ' "$state/log"
[[ $(grep -c 'revision deactivate' "$state/log") == 1 ]]
grep -q 'deactivate .*--old ' "$state/log"
[[ $(grep -c 'job update' "$state/log") == 3 ]]
: > "$state/log"
$script close 12
grep -q 'label remove .*--label pr-12 ' "$state/log"
[[ $(grep -c 'revision deactivate' "$state/log") == 2 ]]
if grep -Eq 'job update|traffic set|deactivate .*--pr123-' "$state/log"; then exit 1; fi
printf 'Revision checks passed\n'
