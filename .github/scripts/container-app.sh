#!/usr/bin/env bash
# Called under the same queue as infrastructure updates. Never route visitors to 'latest'.
set -euo pipefail
app=stamm-phoenix-web
args=(-g "${RESOURCE_GROUP:?}" -n "$app" --only-show-errors)
traffic() { az containerapp ingress traffic show "${args[@]}" -o json; }
revision() { az containerapp revision show "${args[@]}" --revision "$1" -o json; }
retire_previews() {
  local active old
  active=$(az containerapp revision list "${args[@]}" --query '[?properties.active].name' -o tsv)
  for old in $active; do
    if [[ $old == "$app--pr$pr-"* && $old != "${new:-}" ]]; then
      az containerapp revision deactivate "${args[@]}" --revision "$old" -o none
    fi
  done
}
mode=${1:?}; pr=${2:-}
if [[ $mode != main ]]; then [[ $pr =~ ^[1-9][0-9]{0,5}$ ]]; fi
current=$(traffic)
if [[ $mode == close ]]; then
  if jq -e --arg label "pr-$pr" 'any(.[]; .label==$label)' <<<"$current" >/dev/null; then
    az containerapp revision label remove "${args[@]}" --label "pr-$pr" -o none
  fi
  retire_previews
  exit 0
fi
[[ $IMAGE =~ ^websiteastroacr\.azurecr\.io/stamm-phoenix-web@sha256:[a-f0-9]{64}$ ]]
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
  [[ $mode == main && $RELEASE_COMMIT =~ ^[a-f0-9]{40}$ ]]
  mapfile -t variables < <(printf "%s\n" "${variables[@]}" | grep -Ev "^(RELEASE_COMMIT|RELEASE_BASE)=")
  [[ ${RELEASE_BASE:?} =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]]
  variables+=("RELEASE_COMMIT=$RELEASE_COMMIT" "RELEASE_BASE=$RELEASE_BASE")
fi
suffix="r${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
case $mode in
  main) options=(--min-replicas 1 --replace-env-vars "${variables[@]}" SESSION_SECRET=secretref:session-secret);;
  preview)
    suffix="pr$pr-$suffix"
    options=(--min-replicas 0 --replace-env-vars "${variables[@]}" SESSION_SECRET=secretref:preview-session-secret "PREVIEW_DATABASE=website-pr-$pr" "PREVIEW_CONTAINER=pr-$pr" "PREVIEW_PLAYWRIGHT_API=${PLAYWRIGHT_URL:-}");;
  *) exit 2;;
esac
new="$app--$suffix"
az containerapp update "${args[@]}" --image "$IMAGE" --revision-suffix "$suffix" "${options[@]}" -o none
revision "$new" | jq -e --arg image "$IMAGE" --arg pr "$pr" --arg mode "$mode" '
  .properties.template | .containers[0].image==$image and
  any(.containers[0].env[]; .name=="SESSION_SECRET" and .secretRef==(if $mode=="main" then "session-secret" else "preview-session-secret" end)) and
  (.containers[0].env | map({key:.name,value:.value}) | from_entries |
    if $mode=="main" then all(keys[]; startswith("PREVIEW_")|not)
    else .PREVIEW_DATABASE==("website-pr-"+$pr) and .PREVIEW_CONTAINER==("pr-"+$pr) end)' >/dev/null
if [[ $mode == preview ]]; then
  az containerapp revision label add "${args[@]}" --label "pr-$pr" --revision "$new" --yes -o none
  traffic | jq -e --arg new "$new" --arg label "pr-$pr" 'any(.[]; .revisionName==$new and .label==$label and (.weight//0)==0)' >/dev/null
  retire_previews
  exit 0
fi
for attempt in {1..60}; do
  health=$(revision "$new" | jq -r '.properties.healthState')
  if [[ $health == Healthy ]]; then break; fi
  sleep 5
done
[[ $health == Healthy ]]
az containerapp ingress traffic set "${args[@]}" --revision-weight "$new=100" -o none
traffic | jq -e --arg new "$new" 'any(.[]; .revisionName==$new and .weight==100)' >/dev/null
infrastructure/retire-revisions.sh
jobs=$(jq -er '.[].name' infrastructure/timers.json)
for job in $jobs; do
  az containerapp job update -g "$RESOURCE_GROUP" -n "web-$job" --image "$IMAGE" --only-show-errors -o none
done
