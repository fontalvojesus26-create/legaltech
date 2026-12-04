#!/usr/bin/env bash
# PostgreSQL + local vendor schemas only. Requires preexisting official archives; never downloads.
set -euo pipefail
umask 077
[[ "$(uname -s):$(uname -m)" == Linux:x86_64 ]]
[[ $# == 1 ]] || { echo "Uso: $0 /directorio/de/artefactos-oficiales"; exit 2; }
cache=$(cd "$1" && pwd -P)
cd "$(dirname "$0")/../.."
repo=$PWD
tmp=$(mktemp -d /tmp/777-incremental.XXXXXX)
p1=21980 p2=21981
stop() {
 for d in "$tmp/pgdata" "$tmp/prior"; do
   if [[ -f "$d/postmaster.pid" ]]; then "$tmp/bin/postgres/bin/pg_ctl" -D "$d" -m immediate stop >/dev/null 2>&1 || true; fi
 done
 rm -rf -- "$tmp"
}
trap stop EXIT
node --input-type=module - "$p1" "$p2" <<'JS'
import {createServer} from 'node:net';
for(const port of process.argv.slice(2).map(Number)){
 const server=createServer();
 await new Promise((ok,no)=>server.once('error',no).listen(port,'127.0.0.1',ok));
 await new Promise((ok,no)=>server.close(e=>e?no(e):ok()));
}
JS
extract() {
 mkdir -p "$tmp/bin/$1"
 printf '%s  %s\n' "$2" "$cache/$1.tar.zst" | sha256sum -c --status
 zstd -dc "$cache/$1.tar.zst" | python3 -c 'import sys,tarfile; tarfile.open(fileobj=sys.stdin.buffer,mode="r|").extractall(sys.argv[1],filter="data")' "$tmp/bin/$1"
}
# SHA-256 del catálogo oficial Supabase CLI v2.119.0, Linux x86_64.
extract postgres 4a4410791bdeeda2e08fda400039b4319bb26d74e08e68951f38abc9dacd7c26
extract auth bd8f59ed1a817014afe71288c2275ad0396630f016f8cb5ab5129388860ec49b
extract storage c8ce124acfe46a2151052f160a81653f751277516f5c378d93ba7f18e7b3efe4
# Do not inherit connection overrides or an existing home directory.
unset PGHOST PGPORT PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS PGUSER PGSSLMODE PGHOSTADDR PGPASSFILE PGREQUIREAUTH
mkdir -p "$tmp/home" "$tmp/objects" "$tmp/sql"
export HOME="$tmp/home" TMPDIR="$tmp" PATH="$tmp/bin/postgres/bin:$PATH"
export PGDATA="$tmp/pgdata" POSTGRES_USER=supabase_admin POSTGRES_DB=postgres
export POSTGRES_HOST=127.0.0.1 POSTGRES_PORT="$p1" PGSODIUM_KEY_FILE="$tmp/pgsodium_root.key"
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export PGPASSWORD="$POSTGRES_PASSWORD"
printf '%s\n' 'host all all 127.0.0.1/32 scram-sha-256' > "$tmp/hba"
"$tmp/bin/postgres/share/supabase-cli/bin/supabase-postgres-init.sh" -p "$p1" -c 'listen_addresses=127.0.0.1' -c 'unix_socket_directories=' -c "hba_file=$tmp/hba" >"$tmp/pg.log" 2>&1 &
localpid=$!
for i in $(seq 1 80); do
 if pg_isready -h 127.0.0.1 -p "$p1" >/dev/null 2>&1; then break; fi
 kill -0 "$localpid" || { cat "$tmp/pg.log" >&2; exit 3; }
 sleep .15
done
"$tmp/bin/postgres/share/supabase-cli/migrations/migrate.sh" > "$tmp/vendor.log" 2>&1 || { echo 'Falló esquema base local'; exit 4; }
sql(){ psql --no-psqlrc -X -h 127.0.0.1 -p "$1" -U supabase_admin -d postgres -v ON_ERROR_STOP=1 "${@:2}"; }
sql "$p1" > "$tmp/roles.log" <<'SQL'
\getenv localpass POSTGRES_PASSWORD
ALTER ROLE supabase_auth_admin PASSWORD :'localpass';
ALTER ROLE supabase_storage_admin PASSWORD :'localpass';
SQL
jwt=$(openssl rand -hex 32)
export GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$POSTGRES_PASSWORD@127.0.0.1:$p1/postgres?sslmode=disable"
export GOTRUE_DB_DRIVER=postgres GOTRUE_JWT_SECRET="$jwt" GOTRUE_JWT_ADMIN_ROLES=service_role
export API_EXTERNAL_URL=http://127.0.0.1:21982 GOTRUE_SITE_URL=http://127.0.0.1:21982
"$tmp/bin/auth/bin/auth" migrate > "$tmp/auth.log" 2>&1 || { echo 'Falló esquema local Auth'; exit 5; }
export DATABASE_URL="postgres://supabase_storage_admin:$POSTGRES_PASSWORD@127.0.0.1:$p1/postgres?sslmode=disable"
export DB_HOST=127.0.0.1 DB_PORT="$p1" DB_USER=supabase_storage_admin DB_PASSWORD="$POSTGRES_PASSWORD" DB_NAME=postgres
export AUTH_JWT_SECRET="$jwt" TENANT_ID=qa-local REGION=local STORAGE_S3_REGION=us-east-1 GLOBAL_S3_BUCKET=qa-local
export STORAGE_BACKEND=file FILE_STORAGE_BACKEND_PATH="$tmp/objects" STORAGE_FILE_BACKEND_PATH="$tmp/objects"
export NODE_ENV=development S3_PROTOCOL_ENABLED=false VECTOR_ENABLED=false IMGPROXY_URL=
"$tmp/bin/storage/bin/prepare" > "$tmp/storage.log" 2>&1 || { echo 'Falló esquema local Storage'; exit 6; }

node --input-type=module - "$tmp/sql" <<'JS'
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {prepareStagingSchema} from './tools/qa/staging-schema.mjs';
const steps=await prepareStagingSchema();
assert.equal(steps.length,52);
const increments=steps.slice(45);
assert.equal(increments.length,7);
for(const [i,s] of increments.entries()){
 assert.ok(s.name.includes('_v0'+(46+i)+'_'));
 assert.equal(s.adapted,false);
}
for(const {name,sql} of steps)await writeFile(process.argv[2]+'/'+name,sql);
JS
apply(){
 local f=$1
 if ! sql "$p1" -f "$f" >"$tmp/migrate.log" 2>&1 ; then
   cat "$tmp/migrate.log" >&2; exit 7
 fi
}
history=("$tmp"/sql/*.sql)
for f in "${history[@]:0:45}"; do apply "$f"; done
apply "$repo/tools/qa/incremental-fixture.sql"
snapshot() {
 sql "$1" -At <<'SQL'
SELECT jsonb_build_object(
 'case',(SELECT to_jsonb(c) FROM public.lt6_cases c),
 'event',(SELECT to_jsonb(e)-'evidence_id' FROM public.lt7_events e),
 'term',(SELECT to_jsonb(d)-ARRAY['notification_id','accountable_lawyer_id','date_revision'] FROM public.lt6_deadlines d),
 'v1_calendar',(SELECT jsonb_agg(c ORDER BY day,kind,label) FROM lt_private.lt27_calendar_days c WHERE calendar_version='co-judicial-2026-2028-v1'))::text;
SQL
}
snapshot "$p1" >"$tmp/before.json"
sha256sum "$tmp/before.json" | cut -d' ' -f1
sql "$p1" -f tools/qa/incremental-assert.sql -v phase_before=1
# Cold snapshot of disposable PostgreSQL while every process is stopped.
pg_ctl -D "$PGDATA" -m fast stop >/dev/null
wait "$localpid" || true
cp -a "$PGDATA" "$tmp/prior"
pg_ctl -D "$PGDATA" -l "$tmp/upgrade.log" -o "-p $p1 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c hba_file=$tmp/hba" -w start >/dev/null
for f in "${history[@]:45}"; do apply "$f"; printf '%s\n' "Incremento aplicado: $(basename "$f")"; done
snapshot "$p1" >"$tmp/after.json"
cmp "$tmp/before.json" "$tmp/after.json"
sql "$p1" -f tools/qa/incremental-assert.sql -v phase_before=0
pg_ctl -D "$tmp/prior" -l "$tmp/prior.log" -o "-p $p2 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c hba_file=$tmp/hba" -w start >/dev/null
snapshot "$p2" >"$tmp/recovery.json"
cmp "$tmp/before.json" "$tmp/recovery.json"
sql "$p2" -f tools/qa/incremental-assert.sql -v phase_before=1
echo 'Conforme: filas previas idénticas, siete incrementos sin adaptar y copia PostgreSQL anterior restaurada en otro servidor local.'
echo 'No prueba flujo HTTP, recuperación de binarios Storage, portal anterior en navegador ni esquema original alojado.'
