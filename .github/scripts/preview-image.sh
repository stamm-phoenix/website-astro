#!/usr/bin/env bash
set -euo pipefail
registry=stammphoenixpreviewacr
repo=$registry.azurecr.io/website
# Artifact IDs change on replacement, even for the same run and commit.
[[ $PR =~ ^[1-9][0-9]{0,5}$ && $ARTIFACT_ID =~ ^[1-9][0-9]*$ ]]
tag="pr-$PR-artifact-$ARTIFACT_ID"
digest() {
  az acr repository show -n "$registry" --image "website:$tag" --query digest -o tsv
}
case "$1" in
  lookup)
    if value=$(digest 2>/dev/null) && [[ $value =~ ^sha256:[a-f0-9]{64}$ ]]; then
      echo "IMAGE=$repo@$value" >> "$GITHUB_ENV"
      echo 'found=true' >> "$GITHUB_OUTPUT"
    fi
    ;;
  push)
    source .github/scripts/current-preview.sh
    docker load -i "$RUNNER_TEMP/image/website.tar" &
    loader=$!
    az acr login -n "$registry"
    wait "$loader"
    docker tag website:build "$repo:$tag"
    docker push "$repo:$tag"
    value=$(digest)
    [[ $value =~ ^sha256:[a-f0-9]{64}$ ]]
    echo "IMAGE=$repo@$value" >> "$GITHUB_ENV"
    ;;
  *) exit 2 ;;
esac
