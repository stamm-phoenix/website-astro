targetScope = 'resourceGroup'

param location string = resourceGroup().location
param workspaceId string
param appId string
param insightsId string

resource workbook 'Microsoft.Insights/workbooks@2023-06-01' = {
  name: guid(resourceGroup().id, 'stamm-phoenix-monitoring')
  location: location
  kind: 'shared'
  properties: {
    displayName: 'Website-Betrieb'
    category: 'workbook'
    sourceId: insightsId
    serializedData: replace(
      replace(loadTextContent('monitoring-workbook.json'), '__WORKSPACE_ID__', workspaceId),
      '__APP_ID__',
      appId
    )
  }
}

output workbookId string = workbook.id
