#!/usr/bin/env bash
set -euo pipefail
[[ $(git rev-parse HEAD) == "$TESTED_SHA" ]] || exit 0
index=web/src/lib/releases.json
version=$(jq -r 'last | select(.automatic == true and (.highlights | length > 0)) | .version' "$index")
[[ -n $version ]] || exit 0
[[ $version =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]]
latest=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)
[[ $version != "$latest" ]] || exit 0
[[ $(jq -er '.[-2].version' "$index") == "$latest" ]]
# A superseded build may succeed without publishing a deployable artifact.
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID/artifacts?per_page=100" |
  jq -e --arg prefix "candidate-$TESTED_SHA-" 'any(.artifacts[]; (.expired == false and (.name | startswith($prefix))))' >/dev/null
bun web/scripts/release.ts notes --tag "$version" > "$RUNNER_TEMP/notes"
test -s "$RUNNER_TEMP/notes"
[[ $(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) == "$TESTED_SHA" ]] || exit 0
if git show-ref --verify --quiet "refs/tags/$version"; then
  echo 'Tag already exists. Refusing to move it.' >&2
  exit 1
fi
{ echo "<!-- website-notes -->"; cat "$RUNNER_TEMP/notes"; echo "<!-- /website-notes -->"; } > "$RUNNER_TEMP/body"
gh release create "$version" --target "$TESTED_SHA" --title "Website $version" --notes-file "$RUNNER_TEMP/body"
# Releases created by GITHUB_TOKEN do not trigger release.published.
gh workflow run release.yml --ref main -f version="$version"
