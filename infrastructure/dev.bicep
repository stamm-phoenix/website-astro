targetScope = 'resourceGroup'

param location string
param environmentId string
param registryServer string
param runtimeIdentityId string
param runtimeIdentityClientId string
param deployIdentityPrincipalId string
param vaultUri string
param image string

// Only deploy images containing a second, mock-only Astro build. The host,
// database and container are checked together by the application before routing.
resource dev 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'stamm-phoenix-dev'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${runtimeIdentityId}': {} }
  }
  properties: {
    managedEnvironmentId: environmentId
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 3000, allowInsecure: false, transport: 'auto' }
      registries: [{ server: registryServer, identity: runtimeIdentityId }]
      secrets: [{
        name: 'dev-session-secret'
        keyVaultUrl: '${vaultUri}secrets/dev-session-secret'
        identity: runtimeIdentityId
      }]
    }
    template: {
      containers: [{
        name: 'website'
        image: image
        resources: { cpu: json('0.5'), memory: '1Gi' }
        env: [
          { name: 'NODE_ENV', value: 'production' }
          { name: 'APP_ENVIRONMENT', value: 'dev' }
          { name: 'PORT', value: '3000' }
          { name: 'HOST', value: '0.0.0.0' }
          { name: 'AZURE_RUNTIME_IDENTITY_CLIENT_ID', value: runtimeIdentityClientId }
          { name: 'PREVIEW_DATABASE', value: 'website-dev' }
          { name: 'PREVIEW_CONTAINER', value: 'website-dev' }
          { name: 'SESSION_SECRET', secretRef: 'dev-session-secret' }
        ]
        probes: [for kind in ['Startup', 'Readiness', 'Liveness']: {
          type: kind
          httpGet: { path: '/healthz', port: 3000, scheme: 'HTTP' }
          periodSeconds: 5
          failureThreshold: kind == 'Startup' ? 24 : 3
        }]
      }]
      scale: { minReplicas: 0, maxReplicas: 1 }
    }
  }
}
var contributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '358470bc-b998-42bd-ab17-a7e34c199c0f')
resource devDeploy 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(dev.id, deployIdentityPrincipalId, contributor)
  scope: dev
  properties: { roleDefinitionId: contributor, principalId: deployIdentityPrincipalId, principalType: 'ServicePrincipal' }
}
