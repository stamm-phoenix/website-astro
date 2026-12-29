targetScope = 'resourceGroup'

@description('Container image tag/digest for the revision being deployed.')
param image string
param releaseCommit string = ''
param releaseBase string = ''
@description('Render the public pages per request instead of serving the baked ones. Releases keep the value of the serving revision.')
param livePublicPages bool = false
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
  newsletter: false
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
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: registryName
  location: location
  sku: { name: 'Basic' }
  // The 2023-07-01 type omits live properties, so What-if validates this complete state-copied object.
  properties: any({
    adminUserEnabled: false
    anonymousPullEnabled: false
    dataEndpointEnabled: false
    encryption: { status: 'disabled' }
    networkRuleBypassOptions: 'AzureServices'
    policies: {
      azureADAuthenticationAsArmPolicy: { status: 'enabled' }
      exportPolicy: { status: 'enabled' }
      quarantinePolicy: { status: 'disabled' }
      retentionPolicy: { days: 7, status: 'disabled' }
      trustPolicy: { status: 'disabled', type: 'Notary' }
    }
    publicNetworkAccess: 'Enabled'
    zoneRedundancy: 'Disabled'
  })
}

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
  dependsOn: [observability]
  name: 'website-container-app'
  params: {
    appName: appName
    image: image
    releaseCommit: releaseCommit
    releaseBase: releaseBase
    livePublicPages: livePublicPages
    location: location
    appInsightsName: appInsightsName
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
  dependsOn: [observability]
  name: 'website-container-timer-jobs'
  params: {
    location: location
    appInsightsName: appInsightsName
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

module monitoring './monitoring.bicep' = if (deployWorkload) {
  name: 'website-monitoring'
  dependsOn: [app, jobs, observability]
  params: { location: location, appName: appName, appInsightsName: appInsightsName }
}
