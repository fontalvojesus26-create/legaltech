#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$script_dir/../../.." && pwd -P)
test "$(uname -s):$(uname -m)" = Linux:x86_64 || { echo 'Prueba disponible en Linux x86_64.'; exit 1; }
umask 077
qa=$(mktemp -d "${TMPDIR:-/tmp}/777-native-services.XXXXXX")
run="$qa/source"
mkdir -p "$run" "$qa/home"
trap 'rm -rf -- "$qa"' EXIT
# The official release archives are pinned to Supabase CLI v2.119.0's Linux catalog.
if test -n "${QA_ARTIFACT_DIR:-}"; then artifacts=$(cd "$QA_ARTIFACT_DIR" && pwd -P); else artifacts="$qa/downloads"; fi
mkdir -p "$artifacts"
download_and_check() {
 local service=$1 version=$2 manifest_sha=$3 archive_sha=$4
 local file="$service-$version-linux-amd64"
 local url="https://supabase-cli-artifacts.s3.us-east-1.amazonaws.com/$service/$version/$file"
 if ! test -f "$artifacts/$service.manifest.json"; then
   curl --proto '=https' --proto-redir '=https' --fail --location --silent --show-error --max-time 45 "$url.manifest.json" -o "$artifacts/$service.manifest.json"
 fi
 echo "$manifest_sha  $artifacts/$service.manifest.json" | sha256sum -c - >/dev/null
 if ! test -f "$artifacts/$service.tar.zst"; then
   curl --proto '=https' --proto-redir '=https' --fail --location --silent --show-error --max-time 180 "$url.tar.zst" -o "$artifacts/$service.tar.zst"
 fi
 echo "$archive_sha  $artifacts/$service.tar.zst" | sha256sum -c - >/dev/null
 mkdir -p "$qa/bin/$service"
 zstd -dc "$artifacts/$service.tar.zst" | python3 -c 'import sys,tarfile; f=tarfile.open(fileobj=sys.stdin.buffer,mode="r|"); f.extractall(path=sys.argv[1],filter="data")' "$qa/bin/$service"
}
download_and_check postgres 17.11.0.002-r0 cd76249031db380831d773acea6fea8a54104d5ca97bb18db34d05e7bd124e5f 4a4410791bdeeda2e08fda400039b4319bb26d74e08e68951f38abc9dacd7c26
download_and_check auth v2.197.0-r0 ccad45ee54edf7506b055b85dcebee6db8c5b9ec57ac3c6d30baf38bb81b1deb bd8f59ed1a817014afe71288c2275ad0396630f016f8cb5ab5129388860ec49b
download_and_check postgrest v16.4-r0 a3f3f29c4c4c5f7b004b507152f29316bc79df052652fb00ad5ad9bdd6f7be29 d9170378062dba1188c25fb05cd08a3397bb62afd63151812f831eed4fab1051
download_and_check storage v1.79.28-r1 edce6bb24a84e5245956c1de3fa93d96d3813efbe2e5dac105b385ebae7e3f0d c8ce124acfe46a2151052f160a81653f751277516f5c378d93ba7f18e7b3efe4
echo 'Cuatro componentes oficiales verificados por SHA-256.'
# Do not talk to an existing local service by accident.
node --input-type=module - <<'JS'
import {createServer} from 'node:net';
for(const port of [21680,21681,21682,21683,21684,21780,21781,21782,21783,21784,21880]){
 const server=createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
 await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
}
JS
openssl rand -hex 32 > "$run/pg-password"
export PGDATA="$run/pgdata" POSTGRES_USER=supabase_admin POSTGRES_DB=postgres
export POSTGRES_PASSWORD=$(cat "$run/pg-password")
export TMPDIR="$run" HOME="$qa/home" PGSODIUM_KEY_FILE="$run/pgsodium_root.key"
export PATH="$qa/bin/postgres/bin:$PATH" POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=21680
printf '%s\n' 'host all all 127.0.0.1/32 scram-sha-256' > "$run/hba"
"$qa/bin/postgres/share/supabase-cli/bin/supabase-postgres-init.sh" -p "$POSTGRES_PORT" -c 'listen_addresses=127.0.0.1' -c 'unix_socket_directories=' -c "hba_file=$run/hba" > "$run/postgres.log" 2>&1 &
pgpid=$!
cleanup() {
 for pid in "${storagepid:-}" "${restpid:-}" "${authpid:-}" "${portalpid:-}" "$pgpid"; do
   if test -n "$pid"; then kill -TERM "$pid" 2>/dev/null || true; fi
 done
 wait 2>/dev/null || true
 rm -rf -- "$qa"
}
trap cleanup EXIT
for i in $(seq 1 60); do
  if pg_isready -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$pgpid" 2>/dev/null; then echo 'PostgreSQL no inició'; exit 1; fi
  sleep 0.15
done
"$qa/bin/postgres/share/supabase-cli/migrations/migrate.sh" > "$run/vendor-sql.log" 2>&1 || { echo 'Migraciones base oficiales no completaron'; exit 2; }
echo 'PostgreSQL 17.11 y migraciones base oficiales: listos en localhost.'
export PGPASSWORD="$POSTGRES_PASSWORD"
psql -h 127.0.0.1 -p "$POSTGRES_PORT" -U supabase_admin -d postgres --no-psqlrc -v ON_ERROR_STOP=1 > "$run/roles.log" 2>&1 <<'SQL'
\getenv localpass POSTGRES_PASSWORD
ALTER ROLE supabase_auth_admin PASSWORD :'localpass';
ALTER ROLE supabase_storage_admin PASSWORD :'localpass';
ALTER ROLE authenticator PASSWORD :'localpass';
SQL
jwt=$(openssl rand -hex 32)
export QA_JWT="$jwt" QA_REPO="$repo"
auth_db="postgres://supabase_auth_admin:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable"
export GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=21681 GOTRUE_DB_DATABASE_URL="$auth_db" GOTRUE_DB_DRIVER=postgres
export GOTRUE_SITE_URL=http://127.0.0.1:21681 API_EXTERNAL_URL=http://127.0.0.1:21681
export GOTRUE_JWT_SECRET="$jwt" GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
export GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true
export GOTRUE_MFA_TOTP_ENROLL_ENABLED=true GOTRUE_MFA_TOTP_VERIFY_ENABLED=true
"$qa/bin/auth/bin/auth" migrate > "$run/auth-migrate.log" 2>&1 || { echo 'Auth no pudo migrar'; exit 3; }
"$qa/bin/auth/bin/auth" serve > "$run/auth.log" 2>&1 &
authpid=$!
for i in $(seq 1 60); do
  if curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21681/health >/dev/null; then break; fi
  if ! kill -0 "$authpid" 2>/dev/null; then echo 'Auth no inició'; exit 4; fi
  sleep 0.15
done
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {createHmac, randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const {testTotp}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/verify-native-restore.mjs').href);
const origin='http://127.0.0.1:21681';
const value=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const head=value({alg:'HS256',typ:'JWT'});
const payload=value({role:'service_role',iss:'qa-local',exp:Math.floor(Date.now()/1000)+600});
const admin=head+'.'+payload+'.'+createHmac('sha256',process.env.QA_JWT).update(head+'.'+payload).digest('base64url');
const email='qa-auth@example.invalid', password=randomBytes(24).toString('hex');
async function request(path,method='GET',body,token){
 const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
 assert.ok(r.ok,path+' HTTP '+r.status);
 return r.status===204||r.headers.get('content-length')==='0'?null:r.json();
}
try{
 const account=await request('/admin/users','POST',{email,password,email_confirm:true},admin);
 const login=await request('/token?grant_type=password','POST',{email,password});
 const factor=await request('/factors','POST',{factor_type:'totp',friendly_name:'Prueba ficticia'},login.access_token);
 const challenge=await request('/factors/'+factor.id+'/challenge','POST',{},login.access_token);
 const verified=await request('/factors/'+factor.id+'/verify','POST',{challenge_id:challenge.id,code:testTotp(factor.totp.secret)},login.access_token);
 const session=JSON.parse(Buffer.from(verified.access_token.split('.')[1],'base64url'));
 assert.equal(session.aal,'aal2');assert.equal(session.sub,account.id);
 await request('/logout?scope=local','POST',undefined,verified.access_token);
 console.log('Supabase Auth real: cuenta ficticia, enrolamiento, código TOTP, sesión AAL2 y cierre aprobados.');
}catch(e){console.error('Prueba Auth: '+(e.code??e.name)+' '+(typeof e.message==='string'&&/ HTTP [0-9]{3}$/.test(e.message)?e.message:''));process.exitCode=1;}
JS
storage_db="postgres://supabase_storage_admin:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable"
rest_db="postgres://authenticator:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable"
export PGRST_DB_URI="$rest_db" PGRST_SERVER_PORT=21682 PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_SCHEMAS=public
export PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$jwt"
eval "$(node - <<'JS'
const {createHmac}=require('node:crypto');const b=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
for(const [key,role] of [['ANON_KEY','anon'],['SERVICE_KEY','service_role']]){
const x=b({alg:'HS256',typ:'JWT'})+'.'+b({role,iss:'qa-local',exp:Math.floor(Date.now()/1000)+900});
console.log('export '+key+'='+x+'.'+createHmac('sha256',process.env.QA_JWT).update(x).digest('base64url'));
}
JS
)"
mkdir "$run/objects"
export DATABASE_URL="$storage_db" DB_HOST=127.0.0.1 DB_PORT="$POSTGRES_PORT" DB_USER=supabase_storage_admin DB_PASSWORD="$POSTGRES_PASSWORD" DB_NAME=postgres
export AUTH_JWT_SECRET="$jwt" TENANT_ID=qa-local REGION=local STORAGE_S3_REGION=us-east-1 GLOBAL_S3_BUCKET=qa-local
export STORAGE_BACKEND=file FILE_STORAGE_BACKEND_PATH="$run/objects" STORAGE_FILE_BACKEND_PATH="$run/objects"
export SERVER_HOST=127.0.0.1 SERVER_PORT=21683 SERVER_ADMIN_PORT=21684 STORAGE_PORT=21683 PORT=21683
export NODE_ENV=development S3_PROTOCOL_ENABLED=false VECTOR_ENABLED=false IMGPROXY_URL=
"$qa/bin/storage/bin/prepare" > "$run/storage-migrate.log" 2>&1 || { echo 'Storage no pudo migrar'; exit 5; }
echo 'Storage oficial preparó sus tablas.'
work="$run/migrations"
mkdir "$work"
node --input-type=module - "$work" <<'JS'
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {prepareStagingSchema}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/staging-schema.mjs').href);
for(const {name,sql} of await prepareStagingSchema())await writeFile(process.argv[2]+'/'+name,sql);
JS
for f in "$work"/*.sql; do
 if ! psql -h 127.0.0.1 -p "$POSTGRES_PORT" -U supabase_admin -d postgres --no-psqlrc -v ON_ERROR_STOP=1 -f "$f" > "$run/app-migrate.log" 2>&1; then
  echo "No se aplicó la migración de ensayo $(basename "$f")."; exit 6
 fi
done
echo 'Las migraciones de aplicación revisadas se ejecutaron sobre la base oficial aislada.'
"$qa/bin/postgrest/bin/postgrest" > "$run/rest.log" 2>&1 &
restpid=$!
"$qa/bin/storage/bin/storage" > "$run/storage.log" 2>&1 &
storagepid=$!
for i in $(seq 1 70); do
 if curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21682/ >/dev/null && curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21683/status >/dev/null; then
   echo 'Auth, API REST y Storage oficiales respondieron en localhost.'; export QA_FIXTURE="$run/fixture.json"; node "$script_dir/verify-source.mjs"; break
 fi
 if ! kill -0 "$restpid" 2>/dev/null || ! kill -0 "$storagepid" 2>/dev/null; then echo 'No inició REST o Storage.'; exit 7; fi
 sleep 0.2
done
test -s "$run/fixture.json" || { echo 'No se produjo el expediente del ensayo'; exit 8; }

if test "${LEGALTECH_SYNTHETIC_ROSTER:-0}" = 1; then
  # Both additional checks use only the disposable services started above.
  node "$script_dir/verify-synthetic-staff.mjs"
  node "$script_dir/verify-synthetic-clients.mjs"
fi

if test "${LEGALTECH_NATIVE_BROWSER:-0}" = 1; then
  mkdir "$run/portal" "$run/browser-cache"
  git -C "$repo" archive HEAD public src scripts package.json | tar -xf - -C "$run/portal"
  # Never reuse a local production configuration; only the synthetic pin.
  printf '%s\n' '{"url":"https://abcdefghijklmnopqrst.supabase.co","publishableKey":"sb_publishable_native_qa","projectRef":"abcdefghijklmnopqrst","productionReady":true,"portalGateRequired":true}' > "$run/browser-config.json"
  (cd "$run/portal" && LEGALTECH_STAGING_PROJECT_REF=abcdefghijklmnopqrst LEGALTECH_PUBLIC_CONFIG_FILE="$run/browser-config.json" npm run build:portal) > "$run/browser-build.log" 2>&1
  # Load the matching portal shell only into this disposable loopback database.
  # Historical migrations otherwise provide an earlier shell paired with newer JS.
  psql -h 127.0.0.1 -p "$POSTGRES_PORT" -U supabase_admin -d postgres --no-psqlrc -v ON_ERROR_STOP=1 \
    -f "$run/portal/build/portal-release.sql" > "$run/browser-release.log" 2>&1
  PORT=21880 node "$run/portal/src/portal-server.mjs" > "$run/portal.log" 2>&1 & portalpid=$!
  for i in $(seq 1 50); do
    if curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21880/ >/dev/null; then break; fi
    sleep 0.1
  done
  XDG_CACHE_HOME="$run/browser-cache" "${LEGALTECH_PYTHON:-python3}" "$script_dir/verify-browser.py"
  kill -TERM "$portalpid"; wait "$portalpid" 2>/dev/null || true; portalpid=
fi

for pid in "$storagepid" "$restpid" "$authpid" "$pgpid"; do kill -TERM "$pid" 2>/dev/null || true; done
for pid in "$storagepid" "$restpid" "$authpid" "$pgpid"; do wait "$pid" 2>/dev/null || true; done
storagepid= restpid= authpid= pgpid=
test ! -f "$PGDATA/postmaster.pid"
restore=$(mktemp -d "$qa/restored.XXXXXX")
chmod 700 "$restore"
cp -a "$run/pgdata" "$restore/pgdata"
# Failure drill: omit only the copied object store; never alter the source.
case "${LEGALTECH_QA_MISSING_OBJECTS_DRILL:-0}" in
  0) cp -a "$run/objects" "$restore/objects" ;;
  1) mkdir -m 700 "$restore/objects" ;;
  *) echo 'Valor inválido para el ensayo de recuperación incompleta.'; exit 11 ;;
esac
cp -p "$run/pgsodium_root.key" "$restore/pgsodium_root.key"
export PGDATA="$restore/pgdata" PGSODIUM_KEY_FILE="$restore/pgsodium_root.key" POSTGRES_PORT=21780
"$qa/bin/postgres/bin/postgres" -D "$PGDATA" -p "$POSTGRES_PORT" -c 'listen_addresses=127.0.0.1' -c 'unix_socket_directories=' -c "hba_file=$run/hba" > "$restore/postgres.log" 2>&1 &
pgpid=$!
for i in $(seq 1 60); do if pg_isready -h 127.0.0.1 -p "$POSTGRES_PORT" >/dev/null 2>&1; then break; fi; sleep .15; done
export GOTRUE_API_PORT=21781 API_EXTERNAL_URL=http://127.0.0.1:21781 GOTRUE_SITE_URL=http://127.0.0.1:21781
export GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable"
export PGRST_DB_URI="postgres://authenticator:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable" PGRST_SERVER_PORT=21782
export DATABASE_URL="postgres://supabase_storage_admin:$POSTGRES_PASSWORD@127.0.0.1:$POSTGRES_PORT/postgres?sslmode=disable"
export DB_PORT="$POSTGRES_PORT" FILE_STORAGE_BACKEND_PATH="$restore/objects" STORAGE_FILE_BACKEND_PATH="$restore/objects"
export SERVER_PORT=21783 STORAGE_PORT=21783 PORT=21783 SERVER_ADMIN_PORT=21784
"$qa/bin/auth/bin/auth" serve > "$restore/auth.log" 2>&1 & authpid=$!
"$qa/bin/postgrest/bin/postgrest" > "$restore/rest.log" 2>&1 & restpid=$!
"$qa/bin/storage/bin/storage" > "$restore/storage.log" 2>&1 & storagepid=$!
for i in $(seq 1 70); do
 if curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21781/health >/dev/null && curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21782/ >/dev/null && curl --noproxy 127.0.0.1 --fail --silent http://127.0.0.1:21783/status >/dev/null; then
   node "$script_dir/verify-restored.mjs"; exit 0
 fi
 if ! kill -0 "$authpid" 2>/dev/null || ! kill -0 "$restpid" 2>/dev/null || ! kill -0 "$storagepid" 2>/dev/null; then echo 'Fallo al iniciar uno de los servicios restaurados.'; exit 9; fi
 sleep 0.2
done
echo 'No confirmaron salud los servicios restaurados.'; exit 10
