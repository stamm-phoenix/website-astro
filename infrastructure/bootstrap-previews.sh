#!/usr/bin/env bash
# Provision only the preview resource group. The preview login registration has
# group claims and no Graph application permissions or production federation.
set -euo pipefail
rg=website-astro-previews
registry=stammphoenixpreviewacr
login=9061dde6-d6f4-4f7c-b047-54795c00f607
tenant=0e650e3e-3da0-4a47-bf6c-df3dd3980caa
[[ $(az account show --query tenantId -o tsv) == "$tenant" ]]
az group create -n "$rg" -l germanywestcentral -o none
if ! az containerapp env show -g "$rg" -n website-preview-env -o none; then
  az containerapp env create -g "$rg" -n website-preview-env -l germanywestcentral --logs-destination none -o none
fi
if ! az acr show -g "$rg" -n "$registry" -o none; then
  az acr create -g "$rg" -n "$registry" --sku Basic --admin-enabled false -o none
fi
for identity in website-preview-runtime website-preview-deploy; do
  az identity create -g "$rg" -n "$identity" -o none
done
runtime=$(az identity show -g "$rg" -n website-preview-runtime --query principalId -o tsv)
deploy=$(az identity show -g "$rg" -n website-preview-deploy --query principalId -o tsv)
app=$(az ad sp show --id "$login" --query id -o tsv)
scope=$(az group show -n "$rg" --query id -o tsv)
grant() {
  az role assignment create --assignee-object-id "$1" --assignee-principal-type ServicePrincipal --role "$2" --scope "$3" -o none
}
grant "$runtime" AcrPull "$scope/providers/Microsoft.ContainerRegistry/registries/$registry"
grant "$deploy" Reader "$scope"
grant "$deploy" AcrPush "$scope/providers/Microsoft.ContainerRegistry/registries/$registry"
grant "$deploy" 'Container Apps Contributor' "$scope"
grant "$deploy" 'Managed Identity Operator' "$scope/providers/Microsoft.ManagedIdentity/userAssignedIdentities/website-preview-runtime"
grant "$app" 'Storage Blob Data Contributor' "$(az storage account show -g website-astro -n stammphoenixpreviews --query id -o tsv)"
credential=$(jq -n --arg issuer "https://login.microsoftonline.com/$tenant/v2.0" --arg subject "$runtime" \
  '{name:"website-preview-runtime",issuer:$issuer,subject:$subject,audiences:["api://AzureADTokenExchange"]}')
if ! az ad app federated-credential list --id "$login" -o json | jq -e --argjson c "$credential" 'any(.[]; {name,issuer,subject,audiences}==$c)' >/dev/null; then
  az ad app federated-credential create --id "$login" --parameters "$credential" -o none
fi
# Trust only the workflow on main. Never federate the production deployer here.
repo=stamm-phoenix/website-astro
[[ $(gh api "repos/$repo/environments/aca-preview/deployment-branch-policies" --jq '[.branch_policies[]|[.type,.name]]|tostring') == '[["branch","main"]]' ]]
subject="repo:$repo:environment:aca-preview"
if ! az identity federated-credential list -g "$rg" --identity-name website-preview-deploy -o json |
  jq -e --arg sub "$subject" 'any(.[]; .subject==$sub)' >/dev/null; then
  az identity federated-credential create -g "$rg" --identity-name website-preview-deploy -n github-preview \
    --issuer https://token.actions.githubusercontent.com --subject "$subject" --audiences api://AzureADTokenExchange -o none
fi
