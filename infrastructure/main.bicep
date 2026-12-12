targetScope = 'resourceGroup'

@description('Container image tag/digest for the revision being deployed.')
param image string
param releaseCommit string = ''
param releaseBase string = ''
@description('Cloudflare proxy egress CIDR ranges. Supply IPv4 CIDRs; ACA ingress restriction rules require a consistent Allow action.')
param cloudflareCidrs array
@description('Additional temporary IPv4 CIDRs for PR previews or validation. Prefer empty when traffic can arrive through Cloudflare.')
param additionalAllowedCidrs array = []
@description('Explicit ACA ingress traffic targets, including revisionName or label and weight. Preserve current production traffic explicitly; never use latestRevision.')
param trafficTargets array = []
param bootstrapTraffic bool = false
param deployWorkload bool = true
@description('Per-timer schedule switches. Keep false until the equivalent Function App timer is confirmed disabled.')
param enabledTimers object = {
  taskReminders: false
  leitendenrundeReminders: false
  essensplanungAufbewahrung: false
}
@description('Existing Container Apps managed environment; not recreated by this deployment.')
param environmentName string = 'website-astro-env'
@description('Existing Container Registry shared with the Playwright API; not recreated by this deployment.')
param registryName string = 'websiteastroacr'
param appName string = 'stamm-phoenix-web'
param vaultName string = 'stamm-phoenix-web-kv'
param workspaceName string = 'stamm-phoenix-web-logs'
param appInsightsName string = 'stamm-phoenix-web-insights'
param bindCustomDomain bool = false
param bindTestDomain bool = false
@description('Key Vault certificate secret URL; must cover every enabled host (neu and/or www).')
param keyVaultCertificateSecretUrl string = ''
@description('Managed identity resource ID attached to the existing Container Apps environment; required when binding a domain certificate.')
param environmentIdentityResourceId string = ''
@description('Principal ID of the managed identity attached to the existing Container Apps environment.')
param environmentIdentityPrincipalId string = ''
param location string = 'germanywestcentral'

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = { name: environmentName }
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = { name: registryName }

module identities './identities.bicep' = {
  name: 'website-container-identities'
  params: { location: location, registryName: registryName, vaultName: vaultName }
}
module observability './observability.bicep' = {
  name: 'website-container-observability'
  params: { location: location, workspaceName: workspaceName, appInsightsName: appInsightsName }
}
module certificate './certificate.bicep' = if (deployWorkload) {
  name: 'website-container-certificate'
  params: {
    environmentName: environmentName
    location: location
    vaultName: vaultName
    keyVaultCertificateSecretUrl: keyVaultCertificateSecretUrl
    environmentIdentityResourceId: environmentIdentityResourceId
    environmentIdentityPrincipalId: environmentIdentityPrincipalId
    enabled: bindCustomDomain || bindTestDomain
  }
}
module app './container-app.bicep' = if (deployWorkload) {
  name: 'website-container-app'
  params: {
    appName: appName
    image: image
    releaseCommit: releaseCommit
    releaseBase: releaseBase
    location: location
    environmentId: environment.id
    registryServer: registry.properties.loginServer
    runtimeIdentityId: identities.outputs.runtimeIdentityId
    runtimeIdentityClientId: identities.outputs.runtimeIdentityClientId
    deployIdentityPrincipalId: identities.outputs.deployIdentityPrincipalId
    vaultUri: identities.outputs.vaultUri
    cloudflareCidrs: cloudflareCidrs
    additionalAllowedCidrs: additionalAllowedCidrs
    trafficTargets: trafficTargets
    bootstrapTraffic: bootstrapTraffic
    bindCustomDomain: bindCustomDomain
    bindTestDomain: bindTestDomain
    certificateId: certificate!.outputs.certificateId
  }
}
module jobs './timer-jobs.bicep' = if (deployWorkload) {
  name: 'website-container-timer-jobs'
  params: {
    location: location
    environmentId: environment.id
    image: image
    registryServer: registry.properties.loginServer
    runtimeIdentityId: identities.outputs.runtimeIdentityId
    deployIdentityPrincipalId: identities.outputs.deployIdentityPrincipalId
    vaultUri: identities.outputs.vaultUri
    runtimeIdentityClientId: identities.outputs.runtimeIdentityClientId
    enabledTimers: enabledTimers
  }
}

output appName string = deployWorkload ? app!.outputs.appName : appName
output appId string = deployWorkload ? app!.outputs.appId : ''
output appFqdn string = deployWorkload ? app!.outputs.fqdn : ''
output runtimeIdentityClientId string = identities.outputs.runtimeIdentityClientId
output deployIdentityClientId string = identities.outputs.deployIdentityClientId
output infrastructureIdentityClientId string = identities.outputs.infrastructureIdentityClientId
output keyVaultName string = vaultName
output logWorkspaceId string = observability.outputs.workspaceId

@description('Metric alert for Container App HTTP 5xx responses.')
resource serverErrorAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployWorkload) {
  name: '${appName}-http-5xx'
  location: 'global'
  properties: {
    description: 'Container App has observed HTTP 5xx responses.'
    severity: 2
    enabled: true
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    scopes: [app!.outputs.appId]
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [{
        criterionType: 'StaticThresholdCriterion'
        name: 'Http5xx'
        metricName: 'Requests'
        metricNamespace: 'Microsoft.App/containerApps'
        operator: 'GreaterThan'
        threshold: 0
        timeAggregation: 'Total'
        dimensions: [{ name: 'statusCodeCategory', operator: 'Include', values: ['5xx'] }]
      }]
    }
  }
}

@description('First verified dual-build image, then the current dev digest. Empty until bootstrapped.')
param devImage string = ''
module development './dev.bicep' = if (!empty(devImage)) {
  name: 'website-container-dev'
  params: {
    location: location
    environmentId: environment.id
    registryServer: registry.properties.loginServer
    runtimeIdentityId: identities.outputs.runtimeIdentityId
    runtimeIdentityClientId: identities.outputs.runtimeIdentityClientId
    deployIdentityPrincipalId: identities.outputs.deployIdentityPrincipalId
    vaultUri: identities.outputs.vaultUri
    image: devImage
  }
}
