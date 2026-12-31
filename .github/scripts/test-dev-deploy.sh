#!/usr/bin/env bash
set -euo pipefail
export RESOURCE_GROUP=example
export RUNNER_TEMP; RUNNER_TEMP=$(mktemp -d)
trap 'rm -rf "$RUNNER_TEMP"' EXIT
export GITHUB_SHA; GITHUB_SHA=$(printf '%040d' 1)
export IMAGE; IMAGE=websiteastroacr.azurecr.io/stamm-phoenix-web@sha256:$(printf '%064d' 1)
az() {
  [[ $* == *' -n stamm-phoenix-dev '* ]] || exit 2
  case "$*" in
    'containerapp show '*)
      local ready=r2 current_image=$IMAGE
      if [[ $delay == forever || ( $delay == once && ! -e $RUNNER_TEMP/waited ) ]]; then ready=r1; fi
      if [[ $delay == old-image-forever || ( $delay == old-image-once && ! -e $RUNNER_TEMP/waited ) ]]; then
        current_image=${IMAGE%1}2
      fi
      jq -n --arg ready "$ready" --arg image "$current_image" --arg db "$database" '{
        properties:{latestRevisionName:"r2",latestReadyRevisionName:$ready,
        configuration:{ingress:{fqdn:"stamm-phoenix-dev.proudfield-37525178.germanywestcentral.azurecontainerapps.io"}},
        template:{containers:[{image:$image,env:[
          {name:"PREVIEW_DATABASE",value:$db},
          {name:"PREVIEW_CONTAINER",value:"website-dev"},
          {name:"APP_ENVIRONMENT",value:"dev"}]}]}}}' ;;
    'containerapp update '*) touch "$RUNNER_TEMP/updated";;
    *) exit 2;;
  esac
}
curl() {
  case "$*" in
    */healthz) echo ok;;
    */) echo "$status";;
    *) exit 2;;
  esac
}
sleep() { touch "$RUNNER_TEMP/waited"; }
export -f az curl sleep
export delay=none
export database=website status=302
script=.github/scripts/dev-deploy.sh
if "$script"; then exit 1; fi
[[ ! -e $RUNNER_TEMP/updated ]]
database=website-dev
status=200
if "$script"; then exit 1; fi
[[ ! -e $RUNNER_TEMP/candidate.json ]]
status=302
delay=forever
if "$script" 2>"$RUNNER_TEMP/error"; then exit 1; fi
grep -q 'not ready' "$RUNNER_TEMP/error"
[[ ! -e $RUNNER_TEMP/candidate.json ]]
rm "$RUNNER_TEMP/waited"
delay=once
"$script"
[[ -e $RUNNER_TEMP/waited ]]
jq -e --arg image "$IMAGE" --arg sha "$GITHUB_SHA" '.image==$image and .commit==$sha' "$RUNNER_TEMP/candidate.json" >/dev/null
rm "$RUNNER_TEMP/waited" "$RUNNER_TEMP/candidate.json"
delay=old-image-once
"$script"
[[ -e $RUNNER_TEMP/waited ]]
jq -e --arg image "$IMAGE" --arg sha "$GITHUB_SHA" '.image==$image and .commit==$sha' "$RUNNER_TEMP/candidate.json" >/dev/null
rm "$RUNNER_TEMP/candidate.json"
delay=old-image-forever
if "$script" 2>"$RUNNER_TEMP/error"; then exit 1; fi
grep -q 'not ready' "$RUNNER_TEMP/error"
[[ ! -e $RUNNER_TEMP/candidate.json ]]
echo 'Dev data and authentication guard checks passed'
