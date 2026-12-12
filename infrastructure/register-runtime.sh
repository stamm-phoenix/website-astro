#!/usr/bin/env bash
# Run once after bootstrap provisioning, with permission to manage the website registration.
# Do not replace credentials used by Static Web Apps or callbacks of active previews.
set -euo pipefail
: "${RESOURCE_GROUP:?}"
client=5dd5864b-e2c3-4c21-9ef2-8bb3290cd374
tenant=0e650e3e-3da0-4a47-bf6c-df3dd3980caa
[[ $(az account show --query tenantId -o tsv) == "$tenant" ]]
identity=$(az identity show -g "$RESOURCE_GROUP" -n website-runtime --query principalId -o tsv)
[[ $identity =~ ^[0-9a-f-]{36}$ ]]
issuer="https://login.microsoftonline.com/$tenant/v2.0"
credential=$(jq -n --arg issuer "$issuer" --arg subject "$identity" '{name:"website-runtime",issuer:$issuer,subject:$subject,audiences:["api://AzureADTokenExchange"]}')
existing=$(az ad app federated-credential list --id "$client" -o json)
if ! jq -e 'any(.[]; .name=="website-runtime")' <<<"$existing" >/dev/null; then
  az ad app federated-credential create --id "$client" --parameters "$credential" -o none
fi
az ad app federated-credential list --id "$client" -o json | jq -e --argjson expected "$credential" \
  'any(.[]; {name,issuer,subject,audiences}==$expected)' >/dev/null
callbacks() { az ad app show --id "$client" --query web.redirectUris -o json; }
current=$(callbacks)
required=$(jq -c '. + ["https://neu.stamm-phoenix.de/.auth/login/aad/callback",
  "https://stamm-phoenix-dev.proudfield-37525178.germanywestcentral.azurecontainerapps.io/.auth/login/aad/callback",
  "https://www.stamm-phoenix.de/.auth/login/aad/callback",
  "https://stamm-phoenix-web.proudfield-37525178.germanywestcentral.azurecontainerapps.io/.auth/login/aad/callback"] | unique' <<<"$current")
if ! jq -e --argjson required "$required" 'sort==$required' <<<"$current" >/dev/null; then
  mapfile -t urls < <(jq -r '.[]' <<<"$required")
  az ad app update --id "$client" --web-redirect-uris "${urls[@]}"
  callbacks | jq -e --argjson required "$required" '($required - .)==[]' >/dev/null
fi
