targetScope = 'resourceGroup'

param environmentName string
param location string
param vaultName string
param certificateName string = 'cloudflare-origin'
param keyVaultCertificateSecretUrl string = ''
@description('Managed identity attached to the existing Container Apps environment and granted Key Vault Secrets User.')
param environmentIdentityResourceId string = ''
param environmentIdentityPrincipalId string = ''
@description('Leave disabled until the Cloudflare Origin Certificate is uploaded and the managed-environment identity is configured.')
param enabled bool = false

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = { name: environmentName }
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = { name: vaultName }
resource originSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' existing = {
  parent: vault
  name: certificateName
}
var secretRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')

resource environmentCertificateAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (enabled) {
  name: guid(originSecret.id, environmentIdentityPrincipalId, secretRoleId)
  scope: originSecret
  properties: { roleDefinitionId: secretRoleId, principalId: environmentIdentityPrincipalId, principalType: 'ServicePrincipal' }
}
resource certificate 'Microsoft.App/managedEnvironments/certificates@2025-01-01' = if (enabled) {
  parent: environment
  dependsOn: [environmentCertificateAccess]
  name: certificateName
  location: location
  properties: {
    certificateKeyVaultProperties: {
      identity: environmentIdentityResourceId
      keyVaultUrl: keyVaultCertificateSecretUrl
    }
  }
}
output certificateId string = enabled ? certificate.id : ''
