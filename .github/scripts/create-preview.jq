# The runtime identity already has AcrPull from bootstrap-previews.sh.
{
  location: "germanywestcentral",
  identity: {type:"UserAssigned",userAssignedIdentities:{($id):{}}},
  properties: {
    managedEnvironmentId: ($scope + "/providers/Microsoft.App/managedEnvironments/website-preview-env"),
    configuration: {
      activeRevisionsMode: "Single",
      ingress: {external:true,targetPort:3000,allowInsecure:false,transport:"auto"},
      registries: [{server:"stammphoenixpreviewacr.azurecr.io",identity:$id}],
      secrets: [range(4) as $i | {
        name: ["session","nikolaus","orders","altcha"][$i],
        value: .[($i*64):(($i+1)*64)]
      }]
    },
    template: {
      scale: {minReplicas:0,maxReplicas:1},
      containers: [{
        name:$app, image:$image, resources:{cpu:0.5,memory:"1Gi"},
        env: [$ARGS.positional[] | capture("^(?<name>[^=]+)=(?<value>.*)$") |
          if (.value | startswith("secretref:")) then
            {name,secretRef:(.value | ltrimstr("secretref:"))}
          else . end]
      }]
    }
  }
}
