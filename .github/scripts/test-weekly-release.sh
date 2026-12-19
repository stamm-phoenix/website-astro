#!/usr/bin/env bash
# Run the real CLI and publisher with a local model and an isolated manifest.
set -euo pipefail
export RUNNER_TEMP; RUNNER_TEMP=$(mktemp -d)
trap 'rm -rf "$RUNNER_TEMP"' EXIT
export GITHUB_REPOSITORY=example/site TESTED_SHA RUN_ID=17
TESTED_SHA=$(git rev-parse HEAD)
root=$PWD
mkdir -p "$RUNNER_TEMP"/{web/scripts,web/src/lib/changelog/entries,api/lib}
cp web/scripts/release.ts "$RUNNER_TEMP/web/scripts"
cp web/src/lib/{changelog,releases}.ts "$RUNNER_TEMP/web/src/lib"
cp api/lib/{changelog-id,public-site,newsletter-model}.ts "$RUNNER_TEMP/api/lib"
cd "$RUNNER_TEMP"
cat > api/lib/newsletter-highlights.ts <<'TS'
export async function summarize(entries, technical) {
  if (entries.length || technical[0] !== 'Build') throw Error('Wrong technical changes');
  return [{text:'Der Build läuft schneller.'}];
}
TS
cat > git <<'SH'
#!/usr/bin/env bash
case "$1" in
  diff) if [[ $changed == yes ]]; then echo file; fi;;
  log) echo Build;;
  rev-parse) echo "$TESTED_SHA";;
  show-ref) exit 1;;
  *) exit 2;;
esac
SH
chmod +x git
export PATH="$PWD:$PATH" changed=no latest=2026.12.14.1
echo '[{"version":"2026.12.14.1","date":"2026-12-14","entryIds":[],"highlights":[{"text":"Alt."}]}]' > web/src/lib/releases.json
prepare() { bun web/scripts/release.ts prepare --date 2026-12-20 --automatic --published "$latest"; }
prepare
jq -e 'length == 1' web/src/lib/releases.json
changed=yes
prepare
jq -e 'length == 2 and last.automatic and last.entryIds == []' web/src/lib/releases.json
gh() {
  case "$1 $2" in
    "api "*/releases/latest) echo "$latest";;
    "api "*/artifacts*) jq -n --arg name "candidate-$TESTED_SHA-1" '{artifacts:[{expired:false,name:$name}]}';;
    "api "*/commits/main) echo "$TESTED_SHA";;
    "release create") grep -q 'Der Build läuft schneller.' body; echo "$*" >> calls;;
    "workflow run") echo "$*" >> calls;;
    *) exit 2;;
  esac
}
export -f gh
bash "$root/.github/scripts/publish-weekly.sh"
grep -q "release create 2026.12.20.1 --target $TESTED_SHA" calls
grep -q 'workflow run release.yml --ref main -f version=2026.12.20.1' calls
latest=2026.12.20.1
bash "$root/.github/scripts/publish-weekly.sh"
[[ $(wc -l < calls) == 2 ]]
