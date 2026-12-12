#!/usr/bin/env bash
set -euo pipefail

# One-time bootstrap. Run from a signed-in Azure CLI session; never prints credentials.
: "${RESOURCE_GROUP:?Set RESOURCE_GROUP to the migration resource group}"
: "${LOCATION:?Set LOCATION to the Azure region}"
GITHUB_ENVIRONMENT="${GITHUB_ENVIRONMENT:-production}"
IDENTITY_NAME="${IDENTITY_NAME:-website-infra}"
REPOSITORY="${GITHUB_REPOSITORY:-stamm-phoenix/website-astro}"

# One app means approved preview code runs inside the production trust boundary.
# Reject unprotected GitHub environments before establishing any Azure trust.
for env in aca-preview production; do
  gh api "repos/$REPOSITORY/environments/$env" | jq -e '
    any(.protection_rules[]; .type=="required_reviewers" and (.reviewers|length)>0 and .prevent_self_review==true)' >/dev/null || {
    echo "Require independent reviewers on $env before bootstrap." >&2; exit 1
  }
done
for env in aca-main production; do
  gh api "repos/$REPOSITORY/environments/$env/deployment-branch-policies" | jq -e '
    .total_count==1 and .branch_policies[0].name=="main" and .branch_policies[0].type=="branch"' >/dev/null || {
    echo "Restrict $env deployments to the main branch before bootstrap." >&2; exit 1
  }
done
subscription_id="$(az account show --query id -o tsv)"
tenant_id="$(az account show --query tenantId -o tsv)"
rg_id="/subscriptions/${subscription_id}/resourceGroups/${RESOURCE_GROUP}"

az identity create --resource-group "$RESOURCE_GROUP" --name "$IDENTITY_NAME" --location "$LOCATION" --output none
principal_id="$(az identity show --resource-group "$RESOURCE_GROUP" --name "$IDENTITY_NAME" --query principalId -o tsv)"

az identity federated-credential create \
  --resource-group "$RESOURCE_GROUP" \
  --identity-name "$IDENTITY_NAME" \
  --name github-production \
  --issuer https://token.actions.githubusercontent.com \
  --subject "repo:${REPOSITORY}:environment:${GITHUB_ENVIRONMENT}" \
  --audiences api://AzureADTokenExchange \
  --output none

# Deployment can manage resources in this RG and assign only the roles needed there.
for role_id in \
  b24988ac-6180-42a0-ab88-20f7382dd24c \
  f58310d9-a9f6-439a-9e8d-f62e7b41a168; do
  az role assignment create \
    --assignee-object-id "$principal_id" \
    --assignee-principal-type ServicePrincipal \
    --role "$role_id" \
    --scope "$rg_id" \
    --output none
done

printf 'Bootstrap complete.\nTenant: %s\nSubscription: %s\nResource group: %s\nIdentity: %s\nClient ID: %s\nFederated subject: repo:%s:environment:%s\n' \
  "$tenant_id" "$subscription_id" "$RESOURCE_GROUP" "$IDENTITY_NAME" \
  "$(az identity show --resource-group "$RESOURCE_GROUP" --name "$IDENTITY_NAME" --query clientId -o tsv)" \
  "$REPOSITORY" "$GITHUB_ENVIRONMENT"
