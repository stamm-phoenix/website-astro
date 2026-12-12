targetScope = 'resourceGroup'

// Reviewed pull requests can inspect the plan, but cannot apply a deployment.
resource planner 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'website-what-if'
  location: resourceGroup().location
}
resource trust 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: planner
  name: 'github-what-if'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:stamm-phoenix/website-astro:environment:aca-what-if'
    audiences: ['api://AzureADTokenExchange']
  }
}
resource role 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'website-what-if')
  properties: {
    roleName: 'Website infrastructure change preview'
    type: 'CustomRole'
    description: 'Read resources and preview a deployment without write access.'
    assignableScopes: [resourceGroup().id]
    permissions: [{
      actions: [
        '*/read'
        'Microsoft.Resources/deployments/whatIf/action'
        'Microsoft.Resources/deployments/validate/action'
      ]
    }]
  }
}
resource assignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, planner.id, role.id)
  properties: {
    principalId: planner.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: role.id
  }
}
output clientId string = planner.properties.clientId
