targetScope = 'resourceGroup'

param appName string
param image string
param releaseCommit string = ''
param releaseBase string = ''
@description('Render the public pages per request instead of serving the baked ones (docs/eingebackene-inhalte.md).')
param livePublicPages bool = false
param location string
param environmentId string
param registryServer string
param runtimeIdentityId string
param runtimeIdentityClientId string
param deployIdentityPrincipalId string
param vaultUri string
param appInsightsName string
resource insights 'Microsoft.Insights/components@2020-02-02' existing = { name: appInsightsName }
@description('Cloudflare proxy egress CIDR ranges. All entries in this list must use Allow action.')
param cloudflareCidrs array
@description('Additional temporary IPv4 CIDRs for PR previews and controlled validation.')
param additionalAllowedCidrs array = []
@description('Explicit stable revision or label traffic targets and weights. Never route production via latestRevision.')
param trafficTargets array = []
param bootstrapTraffic bool = false
@description('Bind www.stamm-phoenix.de only after the Cloudflare Origin Certificate is installed on the managed environment.')
param bindCustomDomain bool = false
param bindTestDomain bool = false
@description('Resource ID of the managed-environment certificate.')
param certificateId string = ''

var secretNames = [
  'SESSION_SECRET'
  'SAMMELBESTELLUNG_CAMPFLOW_CREATE_ENABLED'
  'NIKOLAUS_STATE_SECRET'
  'SAMMELBESTELLUNG_LINK_SECRET'
  'CAMPFLOW_API_TOKEN'
  'PLAYWRIGHT_API_KEY'
  'NAMI_USERNAME'
  'NAMI_PASSWORD'
  'AZURE_OPENAI_API_KEY'
  'INSTAGRAM_ACCESS_TOKEN'
  'GITHUB_REBUILD_TOKEN'
  'KONTAKT_ALTCHA_SECRET'
  'USAGE_INSIGHTS_CONNECTION_STRING'
  'USAGE_PSEUDONYM_SECRET'
]
var secrets = [for name in secretNames: {
  name: replace(toLower(name), '_', '-')
  keyVaultUrl: '${vaultUri}secrets/${replace(toLower(name), '_', '-')}'
  identity: runtimeIdentityId
}]
var secretEnvironment = [for name in secretNames: {
  name: name
  secretRef: replace(toLower(name), '_', '-')
}]
var allowedCidrs = concat(cloudflareCidrs, additionalAllowedCidrs)

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${runtimeIdentityId}': {} }
  }
  properties: {
    managedEnvironmentId: environmentId
    configuration: {
      activeRevisionsMode: 'Multiple'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
        ipSecurityRestrictions: [for (cidr, i) in allowedCidrs: {
          name: 'allowed-ipv4-${i}'
          description: 'Cloudflare proxy or approved preview/validation source'
          ipAddressRange: cidr
          action: 'Allow'
        }]
        traffic: bootstrapTraffic ? [{ latestRevision: true, weight: 100 }] : trafficTargets
        customDomains: [for host in concat(bindTestDomain ? ['neu.stamm-phoenix.de'] : [], bindCustomDomain ? ['www.stamm-phoenix.de'] : []): {
          name: host
          bindingType: 'SniEnabled'
          certificateId: certificateId
        }]
      }
      registries: [{ server: registryServer, identity: runtimeIdentityId }]
      secrets: concat(secrets, [{ name: 'monitor-connection-string', value: insights.properties.ConnectionString }])
    }
    template: {
      containers: [{
        name: 'website'
        image: image
        resources: { cpu: json('0.5'), memory: '1Gi' }
        env: concat([
          { name: 'NODE_ENV', value: 'production' }
          { name: 'PORT', value: '3000' }
          { name: 'HOST', value: '0.0.0.0' }
          { name: 'AZURE_RUNTIME_IDENTITY_CLIENT_ID', value: runtimeIdentityClientId }
          { name: 'LIVE_PUBLIC_PAGES', value: livePublicPages ? '1' : '0' }
          { name: 'MONITOR_CONNECTION_STRING', secretRef: 'monitor-connection-string' }
        ], secretEnvironment, empty(releaseCommit) ? [] : [
          { name: 'RELEASE_COMMIT', value: releaseCommit }
          { name: 'RELEASE_BASE', value: releaseBase }
        ])
        probes: [
          { type: 'Startup', httpGet: { path: '/healthz', port: 3000, scheme: 'HTTP' }, initialDelaySeconds: 2, periodSeconds: 5, failureThreshold: 24 }
          { type: 'Liveness', httpGet: { path: '/healthz', port: 3000, scheme: 'HTTP' }, initialDelaySeconds: 5, periodSeconds: 10, failureThreshold: 3 }
          { type: 'Readiness', httpGet: { path: '/healthz', port: 3000, scheme: 'HTTP' }, initialDelaySeconds: 2, periodSeconds: 5, failureThreshold: 3 }
        ]
      }]
      scale: {
        minReplicas: 1
        maxReplicas: 3
        rules: [{ name: 'http', http: { metadata: { concurrentRequests: '100' } } }]
      }
    }
  }
}

var appContributorRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '358470bc-b998-42bd-ab17-a7e34c199c0f')
resource deployAppContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(app.id, deployIdentityPrincipalId, appContributorRoleId)
  scope: app
  properties: { roleDefinitionId: appContributorRoleId, principalId: deployIdentityPrincipalId, principalType: 'ServicePrincipal' }
}

output appName string = app.name
output appId string = app.id
output fqdn string = app.properties.configuration.ingress.fqdn
