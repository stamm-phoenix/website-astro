#!/usr/bin/env bash
# Caller holds website-aca-revisions. Keep labeled revisions and every open preview.
set -euo pipefail
app=stamm-phoenix-web
args=(-g "${RESOURCE_GROUP:?}" -n "$app" --only-show-errors)
traffic=$(az containerapp ingress traffic show "${args[@]}" -o json)
jq -e --arg app "$app" 'all(.[]; .latestRevision != true) and
  any(.[]; .weight==100 and (.revisionName | startswith($app+"--") and (startswith($app+"--pr")|not)))' <<<"$traffic" >/dev/null
active=$(az containerapp revision list "${args[@]}" --query '[?properties.active].name' -o tsv)
for old in $active; do
  [[ $old == "$app--"* && $old != "$app--pr"* ]] || continue
  if jq -e --arg old "$old" 'all(.[]; .revisionName!=$old or ((.weight//0)==0 and (.label//"")==""))' <<<"$traffic" >/dev/null; then
    az containerapp revision deactivate "${args[@]}" --revision "$old" -o none
  fi
done
