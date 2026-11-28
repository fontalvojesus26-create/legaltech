import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { decodeJwtRole, validateSupabaseUrl, loadSupabaseConfig, buildSupabaseHeaders } from '../src/supabase.mjs';

const here = fileURLToPath(new URL('../', import.meta.url));
const temp = mkdtempSync(path.join(os.tmpdir(), 'lt777-supabase-'));
let server, mockSupabase;

function fakeJwt(role) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase-demo' })).toString('base64url');
  return `${header}.${payload}.signature`;
}

function child(script, extra = {}) {
  const r = spawnSync(process.execPath, [path.join(here, 'src', script)], {
    cwd: here,
    encoding: 'utf8',
    env: { ...process.env, LEGALTECH_DATA_DIR: temp, ...extra }
  });
  assert.equal(r.status, 0, r.stderr + ' ' + r.stdout);
  return r.stdout;
}

async function startMockSupabase() {
  const storageUploads = [];
  const pushedBundles = [];
  mockSupabase = http.createServer((req, res) => {
    if (req.method === 'POST' && (req.url === '/rest/v1/rpc/rpc_healthcheck' || req.url === '/rest/v1/rpc/legaltech_healthcheck')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ schema: 'legaltech', version: '0.5.0', project_ref: 'wwiyzwsgtwctuyxgjyjj', rls_active: true }));
      return;
    }
    if (req.method === 'POST' && (req.url === '/rest/v1/rpc/rpc_sync_bundle' || req.url === '/rest/v1/rpc/legaltech_sync_bundle')) {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        pushedBundles.push(body.p_bundle);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, synced_records: 8 }));
      });
      return;
    }
    if (req.method === 'POST' && (req.url === '/rest/v1/rpc/rpc_pull_state' || req.url === '/rest/v1/rpc/legaltech_pull_state')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        firm_id: '00000000-0000-4000-8000-000000000777',
        tables: { clients: [], cases: [], privacy_records: [] }
      }));
      return;
    }
    if (req.method === 'GET' && req.url === '/storage/v1/bucket/legaltech-documents') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'legaltech-documents', name: 'legaltech-documents', public: false }));
      return;
    }
    if (req.method === 'POST' && req.url.startsWith('/storage/v1/object/legaltech-documents/')) {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        storageUploads.push({ url: req.url, size: Buffer.concat(chunks).length, mime: req.headers['content-type'] });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Key: req.url.replace('/storage/v1/object/', '') }));
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
  await new Promise(resolve => mockSupabase.listen(0, '127.0.0.1', resolve));
  const port = mockSupabase.address().port;
  return { supabaseUrl: `http://127.0.0.1:${port}`, storageUploads, pushedBundles };
}

async function boot(extraEnv = {}) {
  child('migrate.mjs');
  const text = child('seed.mjs', { DEMO_SEED: '1' });
  const accounts = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^(abogado|auxiliar|secretaria): (\S+) \/ (\S+)$/);
    if (m) accounts[m[1]] = { email: m[2], password: m[3] };
  }
  server = spawn(process.execPath, [path.join(here, 'src/server.mjs')], {
    cwd: here,
    env: { ...process.env, LEGALTECH_DATA_DIR: temp, PORT: '0', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const url = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Timeout iniciando servidor')), 8000);
    server.stdout.on('data', d => {
      output += d.toString();
      const found = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    });
    server.on('exit', code => reject(Error('Servidor no arrancó ' + code + ': ' + output)));
  });
  return { url, accounts };
}

async function login(url, account) {
  const r = await fetch(url + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(account)
  });
  assert.equal(r.status, 200);
  const d = await r.json();
  return { cookie: r.headers.get('set-cookie').split(';')[0], csrf: d.csrf, user: d.user };
}

async function api(url, sess, endpoint, method = 'GET', body) {
  const headers = { cookie: sess.cookie };
  if (method !== 'GET') {
    headers['content-type'] = 'application/json';
    headers['x-csrf-token'] = sess.csrf;
  }
  const r = await fetch(url + endpoint, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('application/json') ? await r.json() : await r.text() };
}

test('v0.5.1: configuracion explícita sin identidad por cabecera ni grants anónimos', () => {
  const publishableKey = 'sb_publishable_test_only';
  assert.equal(decodeJwtRole(publishableKey), 'anon');
  assert.equal(decodeJwtRole('sb_secret_test_only'), 'service_role');
  const cfg = loadSupabaseConfig({
    SUPABASE_URL: 'https://wwiyzwsgtwctuyxgjyjj.supabase.co',
    SUPABASE_ANON_KEY: publishableKey,
    LEGALTECH_STORAGE_MODE: 'dual'
  });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.storageMode, 'local');
  const headers = buildSupabaseHeaders(cfg, {
    profile: 'legaltech', actorId: '550e8400-e29b-41d4-a716-446655440000'
  });
  assert.equal(headers.apikey, publishableKey);
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers['x-legaltech-actor-id'], undefined);
  assert.equal(validateSupabaseUrl('http://remote-project.supabase.co').valid, false);
  assert.equal(validateSupabaseUrl('https://wwiyzwsgtwctuyxgjyjj.supabase.co').valid, true);
  assert.equal(loadSupabaseConfig({SUPABASE_URL:'',SUPABASE_ANON_KEY:''}).configured,false);
  const sql = readFileSync(path.join(here, 'docs/legacy_non_deployable/007_postgresql_supabase_v05.DISABLED.txt'), 'utf8');
  assert.match(sql, /CREATE SCHEMA IF NOT EXISTS legaltech/);
  assert.match(sql, /ALTER TABLE legaltech\.analysis_drafts FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /SELECT auth\.uid\(\)/);
  assert.doesNotMatch(sql, /PERFORM set_config\('session_replication_role'/);
  assert.doesNotMatch(sql, /->> 'x-legaltech-actor-id'/);
  assert.match(sql,/REVOKE EXECUTE ON FUNCTION public\.legaltech_sync_bundle\(jsonb\) FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql,/GRANT EXECUTE ON FUNCTION public\.legaltech_sync_bundle\(jsonb\) TO/);
  assert.match(sql,/DROP POLICY IF EXISTS legaltech_storage_insert/);
  assert.doesNotMatch(sql,/CREATE POLICY legaltech_storage_insert ON storage\.objects/);
});

test('v0.5.1: bloqueo remoto, permisos y privacidad local', async () => {
  const { supabaseUrl, storageUploads, pushedBundles } = await startMockSupabase();
  const { url, accounts } = await boot({
    SUPABASE_URL: supabaseUrl,
    SUPABASE_ANON_KEY: 'sb_publishable_test_only',
    LEGALTECH_STORAGE_MODE: 'dual'
  });
  try {
    const l = await login(url, accounts.abogado);
    const a = await login(url, accounts.auxiliar);
    const s = await login(url, accounts.secretaria);
    const st = await api(url, l, '/api/supabase/status');
    assert.equal(st.status, 200);
    assert.equal(st.data.configured, true);
    assert.equal(st.data.sqlite_user_version, 6);
    assert.equal(st.data.mode, 'supabase-configured-readonly');
    assert.equal(st.data.storage_mode, 'local');
    assert.ok(st.data.security_checklist.every(x=>x.ready===false));
    assert.equal((await api(url, a, '/api/supabase/ping', 'POST', {})).status,403);
    assert.equal((await api(url, s, '/api/supabase/push', 'POST', {})).status,403);
    assert.equal((await api(url, l, '/api/supabase/push', 'POST', {})).status,423);
    assert.equal((await api(url, l, '/api/supabase/pull', 'POST', {})).status,423);
    assert.equal((await api(url, l, '/api/supabase/export-bundle', 'POST', {})).status,423);
    assert.equal(pushedBundles.length,0);
    const uid = '550e8400-e29b-41d4-a716-446655440000';
    assert.equal((await api(url,l,`/api/users/${l.user.id}/supabase-link`,'POST',{supabase_uid:uid})).status,423);
    const caseId=(await api(url,l,'/api/cases')).data.items[0].id;
    const upload=await api(url,l,`/api/cases/${caseId}/documents`,'POST',{
      title:'Prueba documento local',classification:'trabajo',filename:'demo.txt',
      base64:Buffer.from('Documento ficticio de prueba').toString('base64')
    });
    assert.equal(upload.status,201);
    assert.equal(upload.data.storage_provider,'local');
    assert.equal(storageUploads.length,0);
    const clients=(await api(url,l,'/api/clients')).data.items;
    assert.ok(clients.length>0);
    const clientId=clients[0].id;
    const priv=await api(url,l,`/api/clients/${clientId}/privacy`,'POST',{
      record_type:'autorizacion',channel:'escrito',
      basis_or_purpose:'Documento ficticio para prueba de registro Ley 1581.'
    });
    assert.equal(priv.status,201);
    assert.equal(priv.data.privacy_basis,'autorizacion');
  } finally {
    server?.kill('SIGTERM');
    mockSupabase?.close();
  }
});

process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
