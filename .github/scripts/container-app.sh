#!/usr/bin/env bash
# Called under the same queue as infrastructure updates. Never route visitors to 'latest'.
set -euo pipefail
app=stamm-phoenix-web
args=(-g "${RESOURCE_GROUP:?}" -n "$app" --only-show-errors)
traffic() { az containerapp ingress traffic show "${args[@]}" -o json; }
revision() { az containerapp revision show "${args[@]}" --revision "$1" -o json; }
[[ ${1:?} == main && -z ${2:-} ]]
[[ $IMAGE =~ ^websiteastroacr\.azurecr\.io/stamm-phoenix-web@sha256:[a-f0-9]{64}$ ]]
current=$(traffic)
if jq -e 'any(.[]; .latestRevision)' <<<"$current" >/dev/null; then
  # Only the very first Bicep provisioning may route to latest.
  ready=$(az containerapp show "${args[@]}" --query properties.latestReadyRevisionName -o tsv)
  [[ $ready == "$app--"* && $ready != "$app--pr"* ]]
  revision "$ready" | jq -e 'all(.properties.template.containers[0].env[]; .name|startswith("PREVIEW_")|not)' >/dev/null
  az containerapp ingress traffic set "${args[@]}" --revision-weight "$ready=100" -o none
fi
# Updates otherwise inherit the last preview's configuration, not the serving one.
stable=$(traffic | jq -er 'if all(.[]; .latestRevision != true) then .[] | select(.weight==100) | .revisionName else error("Unpinned traffic") end')
[[ $stable == "$app--"* && $stable != "$app--pr"* ]]
environment=$(revision "$stable" | jq -er '
  .properties.template.containers[0].env |
  if any(.[]; .name=="SESSION_SECRET" and .secretRef=="session-secret") and all(.[]; .name|startswith("PREVIEW_")|not)
  then .[] | select(.name!="SESSION_SECRET") | .name+"="+(if .secretRef then "secretref:"+.secretRef else .value end)
  else error("Unexpected production environment") end')
mapfile -t variables <<<"$environment"
if [[ -n ${RELEASE_COMMIT:-} ]]; then
  [[ $RELEASE_COMMIT =~ ^[a-f0-9]{40}$ ]]
  mapfile -t variables < <(printf "%s\n" "${variables[@]}" | grep -Ev "^(RELEASE_COMMIT|RELEASE_BASE)=")
  [[ ${RELEASE_BASE:?} =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]]
  variables+=("RELEASE_COMMIT=$RELEASE_COMMIT" "RELEASE_BASE=$RELEASE_BASE")
fi
suffix="r${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
options=(--min-replicas 1 --replace-env-vars "${variables[@]}" SESSION_SECRET=secretref:session-secret)
new="$app--$suffix"
az containerapp update "${args[@]}" --image "$IMAGE" --revision-suffix "$suffix" "${options[@]}" -o none
revision "$new" | jq -e --arg image "$IMAGE" '
  .properties.template.containers[0] | .image==$image and
  any(.env[]; .name=="SESSION_SECRET" and .secretRef=="session-secret") and
  all(.env[]; .name|startswith("PREVIEW_")|not)' >/dev/null
for attempt in {1..60}; do
  health=$(revision "$new" | jq -r '.properties.healthState')
  if [[ $health == Healthy ]]; then break; fi
  sleep 5
done
[[ $health == Healthy ]]
az containerapp ingress traffic set "${args[@]}" --revision-weight "$new=100" -o none
traffic | jq -e --arg new "$new" 'any(.[]; .revisionName==$new and .weight==100)' >/dev/null
# Keep the release that was live at 18:00 even if the first timer starts late.
slot=$(TZ=Europe/Berlin date '+%F %u%H')
infrastructure/retire-revisions.sh
jobs=$(jq -er '.[].name' infrastructure/timers.json)
for job in $jobs; do
  # "Container infrastructure" creates new jobs after its approval, with the image serving then.
  # The deploy identity has rights on each job only, so Azure may also answer 403 for a missing one.
  if ! message=$(az containerapp job show -g "$RESOURCE_GROUP" -n "web-$job" --only-show-errors -o none 2>&1); then
    if ! grep -qE 'ResourceNotFound|AuthorizationFailed' <<<"$message"; then
      echo "$message" >&2
      exit 1
    fi
    echo "::warning::Job web-$job was not updated because it does not exist or is not accessible. Approve or rerun \"Container infrastructure\"."
    continue
  fi
  extra=()
  if [[ $job == newsletter && -n ${RELEASE_COMMIT:-} && ${slot#* } -ge 718 ]]; then
    day=${slot% *}
    cutoff=$(az containerapp job show -g "$RESOURCE_GROUP" -n web-newsletter -o json |
      jq -r '.properties.template.containers[0].env[] | select(.name=="NEWSLETTER_CUTOFF") | .value')
    if [[ $cutoff != "$day:"* ]]; then
      previous=$(sed -n 's/^RELEASE_BASE=//p' <<<"$environment")
      cutoff="$day:${previous:-none}"
    fi
    extra+=(--set-env-vars "NEWSLETTER_CUTOFF=$cutoff")
  fi
  az containerapp job update -g "$RESOURCE_GROUP" -n "web-$job" --image "$IMAGE" "${extra[@]}" --only-show-errors -o none
done
