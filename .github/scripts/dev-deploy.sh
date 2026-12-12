#!/usr/bin/env bash
set -euo pipefail
args=(-n stamm-phoenix-dev -g "${RESOURCE_GROUP:?}" --only-show-errors)
[[ $IMAGE =~ ^websiteastroacr\.azurecr\.io/stamm-phoenix-web@sha256:[0-9a-f]{64}$ ]]
verify() {
  jq -e '.properties.template.containers[0].env | map({key:.name,value:.value}) | from_entries |
    .APP_ENVIRONMENT=="dev" and .PREVIEW_DATABASE=="website-dev" and .PREVIEW_CONTAINER=="website-dev"' >/dev/null
}
az containerapp show "${args[@]}" -o json | verify
az containerapp update "${args[@]}" --image "$IMAGE" -o none
for attempt in {1..60}; do
  app=$(az containerapp show "${args[@]}" -o json)
  verify <<<"$app"
  if ! jq -e --arg image "$IMAGE" '.properties.template.containers[0].image==$image' <<<"$app" >/dev/null; then
    echo "Unexpected Dev image after update" >&2
    exit 1
  fi
  if jq -e '.properties | (.latestRevisionName | length) > 0 and .latestRevisionName==.latestReadyRevisionName' <<<"$app" >/dev/null; then
    break
  fi
  if (( attempt == 60 )); then
    echo "Dev revision not ready after $attempt checks" >&2
    exit 1
  fi
  sleep 5
done
host=$(jq -er .properties.configuration.ingress.fqdn <<<"$app")
[[ $host == stamm-phoenix-dev.proudfield-37525178.germanywestcentral.azurecontainerapps.io ]]
curl --max-time 90 --retry 3 -fsS "https://$host/healthz" | grep -qx ok
[[ $(curl -sS -o /dev/null -w '%{http_code}' "https://$host/") == 302 ]]
jq -n --arg commit "$GITHUB_SHA" --arg image "$IMAGE" '{commit:$commit,image:$image}' > "$RUNNER_TEMP/candidate.json"
