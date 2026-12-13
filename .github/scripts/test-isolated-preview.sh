#!/usr/bin/env bash
set -euo pipefail
export PR=722 MODE=preview
export IMAGE
IMAGE="stammphoenixpreviewacr.azurecr.io/website@sha256:$(printf '%064d' 1)"
export sandbox; sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export GITHUB_STEP_SUMMARY="$sandbox/summary"
echo '["https://other.invalid/callback"]' > "$sandbox/uris"
az() {
  case "$*" in
    'containerapp list -g website-astro-previews '*) if [[ -f $sandbox/app ]]; then echo stamm-phoenix-pr-722; fi;;
    'identity show -g website-astro-previews -n website-preview-runtime '*) echo '{"id":"preview-id","clientId":"preview-client"}';;
    'containerapp create '*|'containerapp update '*)
      [[ $* == *'-g website-astro-previews -n stamm-phoenix-pr-722 '* &&
         $* == *'PREVIEW_DATABASE=website-pr-722 PREVIEW_CONTAINER=pr-722 '* &&
         $* != *'website-runtime'* && $* != *'CAMPFLOW_API_TOKEN'* ]]
      echo "$2" >> "$sandbox/app";;
    'containerapp show '*)
      local ready=new
      if [[ -f $sandbox/starting ]]; then ready=old; fi
      jq -n --arg image "$IMAGE" --arg ready "$ready" '{
      identity:{userAssignedIdentities:{"preview-id":{}}},
      properties:{latestRevisionName:"new",latestReadyRevisionName:$ready,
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
sleep() { rm "$sandbox/starting"; }
curl() { [[ ! -f $sandbox/starting ]] && echo ok; }
export -f az curl sleep
app=.github/scripts/isolated-preview.sh
redirect=.github/scripts/entra-preview-redirect.sh
if PR=main "$app" || IMAGE="${IMAGE/stammphoenixpreviewacr/websiteastroacr}" "$app"; then exit 1; fi
"$app"; "$redirect"
touch "$sandbox/starting"
"$app"; "$redirect"
[[ ! -e $sandbox/starting ]]
[[ $(cat "$sandbox/app") == $'create\nupdate' ]]
jq -e 'length==2 and any(.[]; startswith("https://stamm-phoenix-pr-722."))' "$sandbox/uris" >/dev/null
export MODE=close
if KEEP_APP=1 "$app" 2>"$sandbox/error"; then exit 1; fi
grep -q 'still exists after deletion' "$sandbox/error"
"$app"; "$redirect"
"$app"; "$redirect"
[[ ! -e $sandbox/app ]]
jq -e '.==["https://other.invalid/callback"]' "$sandbox/uris" >/dev/null
echo 'Isolated preview lifecycle passed'
