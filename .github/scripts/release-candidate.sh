#!/usr/bin/env bash
# Trust only a successful push of this exact main commit, never a PR artifact or mutable tag.
set -euo pipefail
version=${1:?}
[[ $version =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]]
release=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/$version")
jq -e --arg version "$version" '.tag_name==$version and .draft==false and .prerelease==false and .published_at!=null' <<<"$release" >/dev/null
commit=$(git rev-parse --verify "refs/tags/$version^{commit}")
git merge-base --is-ancestor "$commit" origin/main
# Releases up to 2026.12.22.1 were tested under the former file name of the main workflow.
workflows='[".github/workflows/website.yml",".github/workflows/azure-static-web-apps-zealous-water-04f606303.yml"]'
runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs?event=push&branch=main&status=success&head_sha=$commit&per_page=100")
run=$(jq -er --arg sha "$commit" --argjson workflows "$workflows" '.workflow_runs | map(select(.head_sha==$sha and .head_branch=="main" and .event=="push" and .conclusion=="success" and (.path | IN($workflows[])))) | first | .id // empty' <<<"$runs")
artifact=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/artifacts?per_page=100" |
  jq -er --arg prefix "candidate-$commit-" '[.artifacts[]|select(.expired==false and (.name|startswith($prefix)))] | max_by(.created_at).id // empty')
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$artifact/zip" > "$RUNNER_TEMP/candidate.zip"
image=$(unzip -p "$RUNNER_TEMP/candidate.zip" candidate.json |jq -er --arg sha "$commit" 'select(.commit==$sha)|.image')
[[ $image =~ ^websiteastroacr\.azurecr\.io/stamm-phoenix-web@sha256:[a-f0-9]{64}$ ]]
echo "commit=$commit" >> "$GITHUB_OUTPUT"
echo "image=$image" >> "$GITHUB_OUTPUT"
echo "release_id=$(jq -er .id <<<"$release")" >> "$GITHUB_OUTPUT"
