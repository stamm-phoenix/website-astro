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
  return [{title:'Schneller Build',text:'Der Build läuft schneller.'}];
}
TS
cat > git <<'SH'
#!/usr/bin/env bash
case "$1" in
  diff) if [[ $changed == yes ]]; then echo file; fi;;
  log) echo Build;;
  merge-base) [[ $3 == "$TESTED_SHA" && $4 == origin/main ]];;
  show-ref) exit 1;;
  *) exit 2;;
esac
SH
cat > gh <<'SH'
#!/usr/bin/env bash
case "$1 $2" in
  "api "*/releases/latest) echo "$latest";;
  "api "*/generate-notes) [[ " $* " == *" target_commitish=$TESTED_SHA "* ]] && printf "## What's Changed\n* Build by @a in https://github.com/example/site/pull/1\n";;
  "api "*/artifacts*) jq -n --arg name "$artifact-$TESTED_SHA-1" '{artifacts:[{expired:false,name:$name}]}';;
  "release create") grep -q 'Der Build läuft schneller.' body && grep -q '<details>' body && echo "$*" >> calls;;
  "workflow run") echo "$*" >> calls;;
  *) exit 2;;
esac
SH
chmod +x git gh
export PATH="$PWD:$PATH" changed=no latest=2026.12.14.1 artifact=other
echo '[{"version":"2026.12.14.1","date":"2026-12-14","entryIds":[],"highlights":[{"text":"Alt."}]}]' > web/src/lib/releases.json
prepare() { bun web/scripts/release.ts prepare --date 2026-12-20 --published "$latest"; }
prepare
jq -e 'length == 1' web/src/lib/releases.json
changed=yes
prepare
jq -e 'length == 2 and last.entryIds == []' web/src/lib/releases.json
# A superseded image leaves the release to the next tested commit.
bash "$root/.github/scripts/publish-weekly.sh"
[[ ! -e calls ]]
# Entries merged after the preparation do not block the release.
echo 'export default {id:"2026-12-20-09-spaeter",date:"2026-12-20",title:"Später",changes:["Neu."]}' > web/src/lib/changelog/entries/2026-12-20-09-spaeter.ts
artifact=candidate
bash "$root/.github/scripts/publish-weekly.sh"
grep -q "release create 2026.12.20.1 --target $TESTED_SHA" calls
grep -q 'workflow run release.yml --ref main -f version=2026.12.20.1' calls
latest=2026.12.20.1
bash "$root/.github/scripts/publish-weekly.sh"
[[ $(wc -l < calls) == 2 ]]
latest=2026.12.21.1
bash "$root/.github/scripts/publish-weekly.sh"
[[ $(wc -l < calls) == 2 ]]
