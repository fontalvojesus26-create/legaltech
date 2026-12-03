#!/usr/bin/env bash
# Assemble an offline handoff, not a deployment or a database migration.
set -euo pipefail
umask 077
test "$#" = 3 || { echo 'Uso: bash tools/qa/prepare-hosted-pilot.sh <commit-completo> <proyecto-aislado> <config-publica.json>' >&2; exit 2; }
sha=$1
ref=$2
config=$(realpath -- "$3")
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$ref" =~ ^[a-z0-9]{20}$ ]] || { echo 'Indica el commit completo y la referencia Supabase de pruebas.' >&2; exit 2; }
root=$(cd "$(dirname "$0")/../.." && pwd -P)
cd "$root"
test "$(git rev-parse --verify "${sha}^{commit}")" = "$sha"
bundle_dir="$root/build/hosted-pilot"
output="$bundle_dir/$sha-$ref"
work=$(mktemp -d)
pending=''
trap 'rm -rf -- "$work"; if [ -n "$pending" ]; then rm -rf -- "$pending"; fi' EXIT
node tools/qa/hosted-pilot-config.mjs "$ref" "$config" > "$work/pilot.json"
mkdir "$work/source"
git archive --format=tar "$sha" | tar -xf - -C "$work/source"
cd "$work/source"
test ! -e public/public-config.json
node tools/qa/staging-schema.mjs
LEGALTECH_STAGING_PROJECT_REF="$ref" LEGALTECH_PUBLIC_CONFIG_FILE="$work/pilot.json" node scripts/build-portal.mjs
test -z "$(find dist \( -type l -o -name '*.sql' -o -name '.env*' -o -name '*.sqlite*' \) -print -quit)"
ARCHIVE_QA_REF="$ref" node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const ref=process.env.ARCHIVE_QA_REF;
const origin='https://'+ref+'.supabase.co';
const config=JSON.parse(await readFile('dist/public-config.json','utf8'));
assert.equal(config.projectRef,ref);
assert.equal(config.url,origin);
assert.equal(config.portalGateRequired,true);
assert.equal(config.chatPortalEnabled,false);
const headers=await readFile('dist/_headers','utf8');
assert.ok(headers.includes("connect-src 'self' "+origin+";"));
for(const page of ['index.html','supabase.html']){
 const html=await readFile('dist/'+page,'utf8');
 assert.match(html,/id="gate-form"/);
 assert.doesNotMatch(html,/id="(?:login-form|workspace|mfa-form)"/);
}
JS
mkdir -p -- "$bundle_dir"
test ! -e "$output" || { echo 'Ya existe una preparación para este commit y destino; no fue reemplazada.' >&2; exit 3; }
pending=$(mktemp -d "$bundle_dir/.pending.XXXXXX")
mkdir "$pending/privado" "$pending/publico"
cp -- build/staging-schema/{schema.sql,manifest.json} build/portal-release.sql "$pending/privado/"
export LC_ALL=C
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C dist -cf - . | gzip -n > "$pending/publico/portal-qa.tar.gz"
printf '{"commit":"%s","target":"%s","purpose":"synthetic-only-hosted-pilot","applied":false,"deployed":false}\n' "$sha" "$ref" > "$pending/entrega.json"
(cd "$pending" && sha256sum entrega.json publico/portal-qa.tar.gz privado/{schema.sql,manifest.json,portal-release.sql} > SHA256SUMS && sha256sum -c SHA256SUMS)
mv --no-clobber -T -- "$pending" "$output"
test ! -d "$pending" || { echo 'No se reemplazó una preparación existente.' >&2; exit 3; }
pending=''
printf 'Preparación local concluida en %s. No se aplicó SQL ni se publicó el portal.\n' "$output"
