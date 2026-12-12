targetScope = 'resourceGroup'

param location string
param registryName string
param vaultName string
param runtimeIdentityName string = 'website-runtime'
param deployIdentityName string = 'website-deploy'
@description('Created by bootstrap.sh, kept separate so deployment cannot grant itself subscription access.')
param infrastructureIdentityName string = 'website-infra'

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = { name: registryName }
resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: runtimeIdentityName
  location: location
}
resource deploy 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: deployIdentityName
  location: location
}
resource infrastructure 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: infrastructureIdentityName
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Enabled'
    networkAcls: { bypass: 'AzureServices', defaultAction: 'Allow' }
  }
}

var acrPullRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
var acrPushRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '8311e382-0749-4cb8-b61a-304f252e45ec')
var keyVaultSecretsUserRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')

resource runtimePull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, runtime.id, acrPullRoleId)
  scope: registry
  properties: { roleDefinitionId: acrPullRoleId, principalId: runtime.properties.principalId, principalType: 'ServicePrincipal' }
}
resource runtimeSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, runtime.id, keyVaultSecretsUserRoleId)
  scope: vault
  properties: { roleDefinitionId: keyVaultSecretsUserRoleId, principalId: runtime.properties.principalId, principalType: 'ServicePrincipal' }
}
resource deployPush 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, deploy.id, acrPushRoleId)
  scope: registry
  properties: { roleDefinitionId: acrPushRoleId, principalId: deploy.properties.principalId, principalType: 'ServicePrincipal' }
}
@description('Federated identity for the website deploy workflow on main.')
resource deployMain 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: deploy
  name: 'github-aca-main'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:stamm-phoenix/website-astro:environment:aca-main'
    audiences: ['api://AzureADTokenExchange']
  }
}
@description('Federated identity for pull request preview workflows.')
resource deployPullRequest 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: deploy
  name: 'github-preview'
  dependsOn: [deployMain]
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:stamm-phoenix/website-astro:environment:aca-preview'
    audiences: ['api://AzureADTokenExchange']
  }
}

output runtimeIdentityId string = runtime.id
output runtimeIdentityClientId string = runtime.properties.clientId
output runtimeIdentityPrincipalId string = runtime.properties.principalId
output deployIdentityId string = deploy.id
output deployIdentityClientId string = deploy.properties.clientId
output deployIdentityPrincipalId string = deploy.properties.principalId
output infrastructureIdentityClientId string = infrastructure.properties.clientId
output vaultId string = vault.id
output vaultUri string = vault.properties.vaultUri
