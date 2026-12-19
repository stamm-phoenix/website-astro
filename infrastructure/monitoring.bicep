targetScope = 'resourceGroup'

param location string
param appName string
param appInsightsName string
param email string = 'admin@stamm-phoenix.de'

resource app 'Microsoft.App/containerApps@2024-03-01' existing = { name: appName }
resource insights 'Microsoft.Insights/components@2020-02-02' existing = { name: appInsightsName }
// Same destination as the existing managed environment's console and system logs.
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = { name: 'website-astro-logs' }
resource metrics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: app
  name: 'website-metrics'
  properties: {
    workspaceId: logs.id
    metrics: [{ category: 'AllMetrics', enabled: true }]
  }
}

module dashboard './monitoring-workbook.bicep' = {
  name: 'website-monitoring-workbook'
  params: { location: location, workspaceId: logs.id, appId: app.id, insightsId: insights.id }
}

resource notify 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${appName}-admin'
  location: 'global'
  properties: {
    groupShortName: 'PhoenixWeb'
    enabled: true
    emailReceivers: [{ name: 'Technik', emailAddress: email, useCommonAlertSchema: true }]
  }
}

var actions = [{ actionGroupId: notify.id }]
var timers = loadJsonContent('./timers.json')
resource jobFailures 'Microsoft.Insights/metricAlerts@2018-03-01' = [for item in timers: {
  name: 'web-${item.name}-failed'
  location: 'global'
  properties: {
    description: 'Hintergrundaufgabe ${item.name} fehlgeschlagen.'
    severity: 2
    enabled: true
    actions: actions
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    scopes: [resourceId('Microsoft.App/jobs', 'web-${item.name}')]
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [{
        criterionType: 'StaticThresholdCriterion'
        name: 'FailedExecution'
        metricName: 'Executions'
        metricNamespace: 'Microsoft.App/jobs'
        operator: 'GreaterThan'
        threshold: 0
        timeAggregation: 'Total'
        dimensions: [{ name: 'state', operator: 'Include', values: ['Failed'] }]
      }]
    }
  }
}]

var testName = '${appName}-www'
resource availability 'Microsoft.Insights/webtests@2022-06-15' = {
  name: testName
  location: location
  kind: 'standard'
  tags: { 'hidden-link:${insights.id}': 'Resource' }
  properties: {
    SyntheticMonitorId: testName
    Name: testName
    Kind: 'standard'
    Enabled: true
    Frequency: 300
    Timeout: 30
    RetryEnabled: true
    Locations: [
      { Id: 'emea-nl-ams-azr' }
      { Id: 'emea-gb-db3-azr' }
      { Id: 'emea-fr-pra-edge' }
    ]
    Request: {
      RequestUrl: 'https://www.stamm-phoenix.de/'
      HttpVerb: 'GET'
      FollowRedirects: false
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
      ContentValidation: { ContentMatch: 'Phoenix', IgnoreCase: true, PassIfTextFound: true }
    }
  }
}

resource outage 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: '${appName}-unavailable'
  location: 'global'
  properties: {
    description: 'www.stamm-phoenix.de ist von mehreren Standorten aus nicht erreichbar oder das Zertifikat läuft ab.'
    severity: 1
    enabled: true
    actions: actions
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    scopes: [availability.id, insights.id]
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: availability.id
      componentId: insights.id
      failedLocationCount: 2
    }
  }
}
@description('Metric alert for Container App HTTP 5xx responses.')
resource serverErrorAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: '${appName}-http-5xx'
  location: 'global'
  properties: {
    description: 'Container App has observed HTTP 5xx responses.'
    severity: 2
    actions: actions
    enabled: true
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    scopes: [app.id]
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
