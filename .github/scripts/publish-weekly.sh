#!/usr/bin/env bash
# Publish the prepared release at the first tested main commit that has a deployable image.
# Usually that is the release commit. If its image was superseded, a later commit takes over.
set -euo pipefail
index=web/src/lib/releases.json
version=$(jq -r 'last | select(.highlights | length > 0) | .version' "$index")
[[ -n $version ]] || exit 0
[[ $version =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]]
latest=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)
# Also covers a slow run of an older commit after a newer release.
[[ $(printf '%s\n' "$version" "$latest" | sort -V | tail -1) != "$latest" ]] || exit 0
[[ $(jq -er '.[-2].version' "$index") == "$latest" ]]
git merge-base --is-ancestor "$TESTED_SHA" origin/main
if ! gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID/artifacts?per_page=100" |
  jq -e --arg prefix "candidate-$TESTED_SHA-" 'any(.artifacts[]; (.expired == false and (.name | startswith($prefix))))' >/dev/null; then
  echo "::warning::$TESTED_SHA has no deployable image. The next tested commit on main publishes $version."
  exit 0
fi
bun web/scripts/release.ts notes --tag "$version" --target "$TESTED_SHA" > "$RUNNER_TEMP/notes"
test -s "$RUNNER_TEMP/notes"
if git show-ref --verify --quiet "refs/tags/$version"; then
  echo 'Tag already exists. Refusing to move it.' >&2
  exit 1
fi
{ echo "<!-- website-notes -->"; cat "$RUNNER_TEMP/notes"; echo "<!-- /website-notes -->"; } > "$RUNNER_TEMP/body"
gh release create "$version" --target "$TESTED_SHA" --title "Website $version" --notes-file "$RUNNER_TEMP/body"
# Releases created by GITHUB_TOKEN do not trigger release.published.
gh workflow run release.yml --ref main -f version="$version"
