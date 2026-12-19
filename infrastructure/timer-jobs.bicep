targetScope = 'resourceGroup'

param location string
param environmentId string
param image string
param registryServer string
param runtimeIdentityId string
param runtimeIdentityClientId string
param deployIdentityPrincipalId string
param vaultUri string
param appInsightsName string
resource insights 'Microsoft.Insights/components@2020-02-02' existing = { name: appInsightsName }
param enabledTimers object = {
  taskReminders: false
  newsletter: false
  leitendenrundeReminders: false
  essensplanungAufbewahrung: false
}

var timers = loadJsonContent('./timers.json')
var secretNames = [
  'SESSION_SECRET'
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
var env = [for name in secretNames: {
  name: name
  secretRef: replace(toLower(name), '_', '-')
}]

resource jobs 'Microsoft.App/jobs@2024-03-01' = [for item in timers: {
  name: 'web-${item.name}'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${runtimeIdentityId}': {} }
  }
  properties: {
    environmentId: environmentId
    configuration: {
      triggerType: enabledTimers[item.timer] ? 'Schedule' : 'Manual'
      replicaTimeout: 240
      replicaRetryLimit: 0
      scheduleTriggerConfig: enabledTimers[item.timer] ? { cronExpression: item.cron, parallelism: 1, replicaCompletionCount: 1 } : null
      manualTriggerConfig: enabledTimers[item.timer] ? null : { parallelism: 1, replicaCompletionCount: 1 }
      registries: [{ server: registryServer, identity: runtimeIdentityId }]
      secrets: concat(secrets, [{ name: 'monitor-connection-string', value: insights.properties.ConnectionString }])
    }
    template: {
      containers: [{
        name: item.name
        image: image
        command: ['node', 'build/jobs/timer.js']
        args: [enabledTimers[item.timer] ? item.timer : 'check-identity']
        env: concat(env, [
          { name: 'AZURE_RUNTIME_IDENTITY_CLIENT_ID', value: runtimeIdentityClientId }
          { name: 'MONITOR_CONNECTION_STRING', secretRef: 'monitor-connection-string' }
          { name: item.switch, value: enabledTimers[item.timer] ? 'true' : 'false' }
        ])
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
      }]
    }
  }
}]

var jobsContributorRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4e3d2b60-56ae-4dc6-a233-09c8e5a82e68')
resource jobDeployPermissions 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for (item, index) in timers: {
  name: guid(jobs[index].id, deployIdentityPrincipalId, jobsContributorRoleId)
  scope: jobs[index]
  properties: { roleDefinitionId: jobsContributorRoleId, principalId: deployIdentityPrincipalId, principalType: 'ServicePrincipal' }
}]
