#!/usr/bin/env bash
set -euo pipefail
export PR=722 MODE=preview
export IMAGE
IMAGE="stammphoenixpreviewacr.azurecr.io/website@sha256:$(printf '%064d' 1)"
export sandbox; sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export RUNNER_TEMP="$sandbox" HEAD=abc GITHUB_REPOSITORY=org/repo
gh() {
  if [[ $MODE == close || -e $sandbox/stale ]]; then echo '{"state":"closed"}'; else
    echo '{"state":"open","head":{"repo":{"full_name":"org/repo"},"sha":"abc"},"base":{"ref":"main"},"labels":[{"name":"preview"}]}'
  fi
}
export -f gh
export GITHUB_STEP_SUMMARY="$sandbox/summary" GITHUB_OUTPUT="$sandbox/output"
reported() { [[ $(cat "$GITHUB_OUTPUT") == "$1" ]]; : > "$GITHUB_OUTPUT"; }
url=url=https://stamm-phoenix-pr-722.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io
: > "$GITHUB_OUTPUT"
echo '["https://other.invalid/callback"]' > "$sandbox/uris"
az() {
  case "$*" in
    'containerapp list -g website-astro-previews '*) if [[ -f $sandbox/app ]]; then echo stamm-phoenix-pr-722; fi;;
    'identity show -g website-astro-previews -n website-preview-runtime '*) echo '{"id":"preview-id","clientId":"preview-client"}';;
    'group show -n website-astro-previews '*) echo /subscriptions/test/resourceGroups/website-astro-previews;;
    'rest --method put --url https://management.azure.com/subscriptions/test/resourceGroups/website-astro-previews/providers/Microsoft.App/containerApps/stamm-phoenix-pr-722?api-version=2024-03-01 '*)
      jq -e --arg image "$IMAGE" '
        .properties as $p | $p.template.containers[0] as $c |
        $p.configuration.registries[0].identity=="preview-id" and $c.image==$image and
        ($p.configuration.secrets | map(.value) | unique | length==4 and all(.[];length==64)) and
        ($c.env | any(.name=="PREVIEW_DATABASE" and .value=="website-pr-722") and
          any(.name=="PREVIEW_CONTAINER" and .value=="pr-722") and
          any(.name=="PREVIEW_PLAYWRIGHT_API" and .value=="") and
          any(.name=="SESSION_SECRET" and .secretRef=="session"))' "${7#@}" >/dev/null
      echo create >> "$sandbox/app";;
    'containerapp update '*)
      [[ $* == *" --no-wait "* && $* == *'-g website-astro-previews -n stamm-phoenix-pr-722 '* &&
         $* == *'PREVIEW_DATABASE=website-pr-722 PREVIEW_CONTAINER=pr-722 '* &&
         $* != *'website-runtime'* && $* != *'CAMPFLOW_API_TOKEN'* ]]
      echo "$2" >> "$sandbox/app";;
    'containerapp show '*)
      if [[ -e $sandbox/failed ]]; then echo '{"properties":{"provisioningState":"Failed"}}'; return; fi
      if [[ -e $sandbox/missing ]]; then echo "(ResourceNotFound)" >&2; return 3; fi
      local ready=new
      if [[ -f $sandbox/starting ]]; then ready=old; fi
      jq -n --arg image "$IMAGE" --arg ready "$ready" '{
      identity:{userAssignedIdentities:{"preview-id":{}}},
      properties:{provisioningState:"Succeeded",latestRevisionName:"new",latestReadyRevisionName:$ready,
        configuration:{ingress:{fqdn:"stamm-phoenix-pr-722.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io"}},
        template:{containers:[{image:$image,env:[{name:"APP_ENVIRONMENT",value:"preview"},
          {name:"PREVIEW_DATABASE",value:"website-pr-722"},{name:"PREVIEW_CONTAINER",value:"pr-722"}]}]}}}';;
    'containerapp delete -g website-astro-previews -n stamm-phoenix-pr-722 '*)
      if [[ -z ${KEEP_APP:-} ]]; then rm "$sandbox/app"; fi;;
    'ad app show --id 9061dde6-d6f4-4f7c-b047-54795c00f607 '*) cat "$sandbox/uris";;
    'rest --method PATCH --url https://graph.microsoft.com/v1.0/applications/3f8aac4f-9c77-4649-96d9-0df0228ae78c '*) jq '.web.redirectUris' <<<"$7" > "$sandbox/uris";;
    *) exit 2;;
  esac
}
sleep() { rm -f "$sandbox/starting" "$sandbox/missing"; }
curl() { [[ ! -f $sandbox/starting ]] && echo ok; }
export -f az curl sleep
app=.github/scripts/isolated-preview.sh
redirect=.github/scripts/entra-preview-redirect.sh
if PR=main "$app" || IMAGE="${IMAGE/stammphoenixpreviewacr/websiteastroacr}" "$app"; then exit 1; fi
"$app"; "$redirect"
reported "$url"
touch "$sandbox/starting"
"$app"; "$redirect"
reported "$url"
[[ ! -e $sandbox/starting ]]
[[ $(cat "$sandbox/app") == $'create\nupdate' ]]
jq -e 'length==2 and any(.[]; startswith("https://stamm-phoenix-pr-722."))' "$sandbox/uris" >/dev/null
touch "$sandbox/missing"
"$app"
reported "$url"
[[ ! -e $sandbox/missing ]]
touch "$sandbox/failed"
if "$app" 2>"$sandbox/error"; then exit 1; fi
grep -q "provisioning Failed" "$sandbox/error"
reported ''
rm "$sandbox/failed"
touch "$sandbox/stale"
"$app"; "$redirect"
[[ $(wc -l < "$sandbox/app") == 4 ]]
reported ''
rm "$sandbox/stale"
export MODE=close
if KEEP_APP=1 "$app" 2>"$sandbox/error"; then exit 1; fi
grep -q 'still exists after deletion' "$sandbox/error"
reported ''
"$app"; "$redirect"
reported removed=true
"$app"; "$redirect"
[[ ! -e $sandbox/app ]]
jq -e '.==["https://other.invalid/callback"]' "$sandbox/uris" >/dev/null
echo 'Isolated preview lifecycle passed'
