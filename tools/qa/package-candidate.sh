#!/usr/bin/env bash
# Build a reproducible QA archive from the committed tree only. No deploy.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd -P)
cd "$root"
commit=$(git rev-parse --verify 'HEAD^{commit}')
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/source"
git archive --format=tar "$commit" | tar -xf - -C "$work/source"
# Shell inputs may target a real project. Never inherit target or config here.
unset LEGALTECH_STAGING_PROJECT_REF LEGALTECH_PUBLIC_CONFIG_FILE
cd "$work/source"
test ! -f public/public-config.json
if ! npm test > "$work/tests.log" 2>&1; then
  tail -n 60 "$work/tests.log" >&2
  exit 1
fi
test -z "$(find dist -type l -print -quit)"
test -z "$(find dist -type f \( -iname '*.sql' -o -name '.env*' -o -iname '*.sqlite*' \) -print -quit)"
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const config=JSON.parse(await readFile('dist/public-config.json','utf8'));
assert.equal(config.productionReady,false);
assert.equal(config.portalGateRequired,true);
assert.ok(!config.url && !config.publishableKey && !config.projectRef);
for(const page of ['index.html','supabase.html']){
 const html=await readFile('dist/'+page,'utf8');
 assert.match(html,/id="gate-form"/);
 assert.doesNotMatch(html,/id="(?:login-form|workspace|mfa-form)"/);
}
JS
export LC_ALL=C
archive="$work/777-legaltech-qa.tar.gz"
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C dist -cf - . | gzip -n > "$archive"
version=$(node -p "require('./package.json').version")
sha=$(sha256sum "$archive" | cut -d ' ' -f 1)
tests=$(sed -nE 's/^[^a-zA-Z0-9]*tests ([0-9]+).*/\1/p' "$work/tests.log" | tail -n 1)
test -n "$tests"
output="$root/build/release-candidate/$commit"
mkdir -p "$output"
cp "$archive" "$output/777-legaltech-qa.tar.gz"
printf '{"version":"%s","commit":"%s","sha256":"%s","tests":%s,"productionReady":false}\n' \
  "$version" "$commit" "$sha" "$tests" > "$output/verification.json"
printf '%s  777-legaltech-qa.tar.gz\n' "$sha" > "$output/SHA256SUMS"
cat "$output/verification.json"
