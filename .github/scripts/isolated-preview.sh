#!/usr/bin/env bash
set -euo pipefail
[[ $PR =~ ^[1-9][0-9]{0,5}$ ]]
source .github/scripts/current-preview.sh
rg=website-astro-previews
app=stamm-phoenix-pr-$PR
args=(-g "$rg" -n "$app" --only-show-errors)
lookup() { az containerapp list -g "$rg" --query "[?name=='$app'].name" -o tsv; }
existing=$(lookup)
if [[ $MODE == close ]]; then
  if [[ $existing == "$app" ]]; then
    az containerapp delete "${args[@]}" --yes -o none
    remaining=$(lookup)
    if [[ -n $remaining ]]; then
      echo "Preview $app still exists after deletion" >&2
      exit 1
    fi
  fi
  echo 'removed=true' >> "$GITHUB_OUTPUT"
  exit 0
fi
[[ $MODE == preview && $IMAGE =~ ^stammphoenixpreviewacr\.azurecr\.io/website@sha256:[a-f0-9]{64}$ ]]
identity=$(az identity show -g "$rg" -n website-preview-runtime -o json)
id=$(jq -er .id <<<"$identity")
client=$(jq -er .clientId <<<"$identity")
vars=(NODE_ENV=production PORT=3000 HOST=0.0.0.0 APP_ENVIRONMENT=preview
  "AZURE_RUNTIME_IDENTITY_CLIENT_ID=$client" "PREVIEW_DATABASE=website-pr-$PR" "PREVIEW_CONTAINER=pr-$PR"
  "PREVIEW_PLAYWRIGHT_API=${PLAYWRIGHT_URL:-}" SESSION_SECRET=secretref:session
  NIKOLAUS_STATE_SECRET=secretref:nikolaus SAMMELBESTELLUNG_LINK_SECRET=secretref:orders KONTAKT_ALTCHA_SECRET=secretref:altcha)
if [[ -z $existing ]]; then
  # The CLI retries a redundant role assignment for over a minute on create.
  scope=$(az group show -n "$rg" --query id -o tsv)
  body=$(mktemp)
  trap 'rm -f "$body"' EXIT
  openssl rand -hex 128 | jq -R --arg id "$id" --arg scope "$scope" --arg app "$app" \
    --arg image "$IMAGE" -f .github/scripts/create-preview.jq --args "${vars[@]}" > "$body"
  az rest --method put --url "https://management.azure.com$scope/providers/Microsoft.App/containerApps/$app?api-version=2024-03-01" \
    --body "@$body" -o none
else
  az containerapp update "${args[@]}" --image "$IMAGE" --replace-env-vars "${vars[@]}" --no-wait -o none
fi
host="$app.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io"
# During an update the old revision can still answer /healthz.
for attempt in {1..60}; do
  if (( attempt % 3 == 1 )); then source .github/scripts/current-preview.sh; fi
  if ! snapshot=$(az containerapp show "${args[@]}" -o json 2>"$RUNNER_TEMP/preview-error"); then
    if (( attempt <= 3 )) && grep -q "(ResourceNotFound)" "$RUNNER_TEMP/preview-error"; then
      sleep 5
      continue
    fi
    echo "Cannot read preview $app" >&2
    exit 1
  fi
  state=$(jq -r .properties.provisioningState <<<"$snapshot")
  if [[ $state == Failed || $state == Canceled ]]; then
    echo "Preview $app provisioning $state" >&2
    exit 1
  fi
  if jq -e --arg image "$IMAGE" '.properties | .provisioningState=="Succeeded" and
    .template.containers[0].image==$image and (.latestRevisionName | length) > 0 and
    .latestReadyRevisionName == .latestRevisionName' <<<"$snapshot" >/dev/null; then
    break
  fi
  if (( attempt == 60 )); then
    echo "Preview $app did not switch to the new revision" >&2
    exit 1
  fi
  sleep 5
done
jq -e --arg id "$id" --arg host "$host" --arg image "$IMAGE" '
  (.identity.userAssignedIdentities | keys | map(ascii_downcase)) == [($id|ascii_downcase)] and
  .properties.configuration.ingress.fqdn==$host and .properties.template.containers[0].image==$image and
  (.properties.template.containers[0].env | map({key:.name,value:.value}) | from_entries |
    .APP_ENVIRONMENT=="preview" and .PREVIEW_DATABASE==("website-pr-"+env.PR) and .PREVIEW_CONTAINER==("pr-"+env.PR))' <<<"$snapshot" >/dev/null
curl -fsS --retry-max-time 75 --retry 12 --retry-all-errors --retry-delay 5 --max-time 60 "https://$host/healthz" | grep -qx ok
# Stale requests exit before this line, so only a serving preview reports its URL.
echo "url=https://$host" >> "$GITHUB_OUTPUT"
