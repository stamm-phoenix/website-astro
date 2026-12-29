#!/usr/bin/env bash
# Exercise the release queue without Azure credentials.
set -euo pipefail
export RESOURCE_GROUP=test GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1
export IMAGE="websiteastroacr.azurecr.io/stamm-phoenix-web@sha256:$(printf '%064d' 1)"
export state; state=$(mktemp -d); trap 'rm -rf "$state"' EXIT
export prefix=stamm-phoenix-web--
export missing=none job_error= live=0
cat > "$state/traffic" <<JSON
[{"revisionName":"${prefix}old","weight":100},{"revisionName":"${prefix}keep","label":"fallback"}]
JSON
date() {
  if [[ $1 == '+%F %u%H' ]]; then echo '2026-12-20 718'; else command date "$@"; fi
}
export -f date
az() {
  echo "$*" >> "$state/log"
  case "$*" in
    'containerapp ingress traffic show '*) cat "$state/traffic";;
    'containerapp ingress traffic set '*)
      jq '.[0].revisionName="stamm-phoenix-web--r123-1"' "$state/traffic" > "$state/next"; mv "$state/next" "$state/traffic";;
    'containerapp job show '*"-n $missing "*) echo "($job_error) web-newsletter" >&2; return 1;;
    'containerapp job show '*) echo '{"properties":{"template":{"containers":[{"env":[]}]}}}';;
    'containerapp revision show '*)
      local env='[{"name":"SESSION_SECRET","secretRef":"session-secret"},{"name":"PORT","value":"3000"},{"name":"LIVE_PUBLIC_PAGES","value":"'"$live"'"},{"name":"RELEASE_BASE","value":"2026.12.12.1"}]'
      jq -n --arg image "$IMAGE" --argjson env "$env" '{properties:{healthState:"Healthy",template:{containers:[{image:$image,env:$env}]}}}';;
    'containerapp revision list '*) printf '%s\n' "${prefix}"{old,keep,pr12-old,pr123-old,pr12-r123-1,r123-1};;
    'containerapp revision deactivate '*|'containerapp update '*|'containerapp job update '*|'containerapp revision label remove '*) :;;
    *) exit 2;;
  esac
}
export -f az
script=.github/scripts/container-app.sh
if "$script" preview 12 || "$script" close 12; then exit 1; fi
[[ ! -s "$state/log" ]]
RELEASE_COMMIT=$(printf "%040d" 2) RELEASE_BASE=2026.12.12.2 "$script" main
grep -q "RELEASE_COMMIT=$(printf "%040d" 2) RELEASE_BASE=2026.12.12.2" "$state/log"
grep -q 'update .*PORT=3000 .*SESSION_SECRET=secretref:session-secret ' "$state/log"
# The switch from Bicep (infrastructure/container-app.bicep) stays as the serving revision has it.
grep -q 'update .*--replace-env-vars .*LIVE_PUBLIC_PAGES=0 ' "$state/log"
[[ $(grep -c 'revision deactivate' "$state/log") == 1 ]]
grep -q 'deactivate .*--old ' "$state/log"
[[ $(grep -c 'job update' "$state/log") == 4 ]]
grep -q 'job update .*web-newsletter .*NEWSLETTER_CUTOFF=2026-12-20:2026.12.12.1' "$state/log"
# A timer whose infrastructure is not applied yet must not keep the others on the old image.
for job_error in ResourceNotFound AuthorizationFailed; do
  : > "$state/log"
  missing=web-newsletter "$script" main > "$state/out"
  [[ $(grep -c 'job update' "$state/log") == 3 ]]
  if grep -q 'job update .*web-newsletter' "$state/log"; then exit 1; fi
  grep -q '^::warning::.*web-newsletter' "$state/out"
done
# Any other error must still fail the release.
if missing=web-newsletter job_error=TooManyRequests "$script" main 2>/dev/null; then exit 1; fi
# Once Bicep turns the switch on, a release keeps it on.
: > "$state/log"
live=1 "$script" main
grep -q 'update .*--replace-env-vars .*LIVE_PUBLIC_PAGES=1 ' "$state/log"
printf 'Revision checks passed\n'
