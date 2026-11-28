import { fileURLToPath } from 'node:url';
// 777 LEGALTECH v0.5 · Conector nativo hacia Supabase (PostgreSQL + RLS + Auth + Storage)
// Preconfigurado para: https://wwiyzwsgtwctuyxgjyjj.supabase.co
// Soporta llaves modernas `sb_publishable_...` / `sb_secret_...` y tokens JWT `eyJ...`.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';

const PRIVACY_TYPES = ['autorizacion', 'consulta', 'reclamo', 'supresion', 'rectificacion', 'otra_base'];
const PRIVACY_CHANNELS = ['escrito', 'correo', 'presencial', 'portal', 'otro'];
const PRIVACY_STATUSES = ['registrado', 'en_tramite', 'atendido'];
const DEFAULT_FIRM_ID = '00000000-0000-4000-8000-000000000777';
const DEFAULT_SUPABASE_URL = ''; // No conectar por defecto a ningún proyecto
const DEFAULT_SUPABASE_ANON_KEY = ''; // Configuración explícita en entorno local
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseDotEnv() {
  try {
    const envPath = path.resolve(fileURLToPath(new URL('../.env', import.meta.url)));
    if (!fs.existsSync(envPath)) return {};
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    const out = {};
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

export function decodeJwtRole(token) {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (trimmed.startsWith('sb_publishable_')) return 'anon';
  if (trimmed.startsWith('sb_secret_')) return 'service_role';
  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.role || null;
  } catch {
    return null;
  }
}

export function isJwtFormat(token) {
  return typeof token === 'string' && token.trim().startsWith('eyJ') && token.trim().split('.').length === 3;
}

export function validateSupabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'No configurada' };
  }
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'URL con formato inválido' };
  }
  if (u.username || u.password) {
    return { valid: false, reason: 'La URL de Supabase no debe incluir credenciales embebidas' };
  }
  const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'https:' && !(isLocal && u.protocol === 'http:')) {
    return { valid: false, reason: 'Se exige HTTPS para proyectos Supabase remotos (HTTP solo en 127.0.0.1/localhost)' };
  }
  return { valid: true, origin: u.origin, hostname: u.hostname, isLocal };
}

export function loadSupabaseConfig(envOverrides = {}) {
  const fileEnv = parseDotEnv();
  const get = (k, def = '') => {
    if (k in envOverrides) return typeof envOverrides[k] === 'string' ? envOverrides[k].trim() : def;
    if (k in process.env) return typeof process.env[k] === 'string' ? process.env[k].trim() : def;
    if (k in fileEnv && fileEnv[k] !== '') return fileEnv[k].trim();
    return def;
  };
  const rawUrl = get('SUPABASE_URL', DEFAULT_SUPABASE_URL);
  const anonKey = get('SUPABASE_ANON_KEY', DEFAULT_SUPABASE_ANON_KEY);
  const serviceRoleKey = get('SUPABASE_SERVICE_ROLE_KEY', '');
  const schema = get('SUPABASE_SCHEMA', 'legaltech');
  const bucket = get('SUPABASE_STORAGE_BUCKET', 'legaltech-documents');
  const firmId = get('SUPABASE_FIRM_ID', DEFAULT_FIRM_ID);
  const storageMode = 'local'; // Bloqueo preventivo de replicación remota en v0.5.1

  const urlCheck = validateSupabaseUrl(rawUrl);
  const anonRole = decodeJwtRole(anonKey);
  const serviceRole = decodeJwtRole(serviceRoleKey);

  let keyRoleWarning = null;
  if (anonRole === 'service_role') {
    keyRoleWarning = 'CRÍTICO: SUPABASE_ANON_KEY contiene una llave secreta/service_role (bypasea RLS). Reemplácela por la llave anon o sb_publishable_.';
  } else if (anonKey && anonRole && anonRole !== 'anon') {
    keyRoleWarning = `Advertencia: SUPABASE_ANON_KEY declara rol "${anonRole}" en lugar de "anon".`;
  }

  const configured = Boolean(urlCheck.valid && anonKey && !keyRoleWarning);

  return {
    configured,
    mode: configured ? 'supabase-configured-readonly' : 'local-sqlite',
    storageMode,
    url: urlCheck.valid ? urlCheck.origin : null,
    urlCheck,
    schema,
    bucket,
    firmId: UUID_RE.test(firmId) ? firmId : DEFAULT_FIRM_ID,
    anonKey,
    serviceRoleKey,
    keys: {
      anon_configured: Boolean(anonKey),
      anon_format: anonKey.startsWith('sb_publishable_') ? 'sb_publishable' : isJwtFormat(anonKey) ? 'jwt' : anonKey ? 'custom' : 'none',
      anon_role: anonRole,
      service_role_configured: Boolean(serviceRoleKey),
      service_role_claim: serviceRole,
      key_role_warning: keyRoleWarning
    }
  };
}

export function buildSupabaseHeaders(config, { profile = null, actorId = null, contentType = 'application/json' } = {}) {
  const activeKey = config.anonKey; // Nunca usar claves privilegiadas en solicitudes de usuario
  const headers = {
    apikey: activeKey
  };
  if (contentType) headers['Content-Type'] = contentType;
  // Con `sb_publishable_...` / `sb_secret_...`, el API Gateway de Supabase usa `apikey`
  // y solo espera `Authorization: Bearer` si el token es un JWT (formato `eyJ...`).
  if (isJwtFormat(activeKey)) {
    headers.Authorization = `Bearer ${activeKey}`;
  }
  if (profile) {
    headers['Accept-Profile'] = profile;
    headers['Content-Profile'] = profile;
  }
  // No confiar en IDs de usuario suministrados mediante cabeceras HTTP.
  // Se requieren JWT reales de Supabase Auth para operaciones con datos.
  return headers;
}

async function callSupabaseRpc(config, rpcName, publicFallbackName, payload = {}, actorId = null) {
  // Intentar primero en el esquema dedicado `legaltech`
  const primaryRes = await fetch(`${config.url}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: buildSupabaseHeaders(config, { profile: config.schema, actorId }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(7000)
  });
  if (primaryRes.ok) {
    return { ok: true, status: primaryRes.status, data: await primaryRes.json().catch(() => ({})), via: `${config.schema}.${rpcName}` };
  }
  const errBody = await primaryRes.text().catch(() => '');
  // Si el esquema `legaltech` aún no está en Exposed Schemas (PGRST106) o no encuentra la ruta, probar wrapper en `public`
  if (publicFallbackName && (primaryRes.status === 404 || primaryRes.status === 406 || errBody.includes('PGRST106'))) {
    const fallbackRes = await fetch(`${config.url}/rest/v1/rpc/${publicFallbackName}`, {
      method: 'POST',
      headers: buildSupabaseHeaders(config, { profile: null, actorId }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(7000)
    });
    if (fallbackRes.ok) {
      return { ok: true, status: fallbackRes.status, data: await fallbackRes.json().catch(() => ({})), via: `public.${publicFallbackName}` };
    }
    const fbErr = await fallbackRes.text().catch(() => '');
    return { ok: false, status: fallbackRes.status, error: fbErr || errBody };
  }
  return { ok: false, status: primaryRes.status, error: errBody };
}

export async function pingSupabase(config = loadSupabaseConfig(), actorId = null) {
  if (!config.urlCheck.valid) {
    return {
      ok: false,
      reachable: false,
      reason: `SUPABASE_URL no válida: ${config.urlCheck.reason}`,
      checks: { rest_rpc: false, storage_bucket: false }
    };
  }
  if (!config.anonKey) {
    return {
      ok: false,
      reachable: false,
      reason: 'Falta configurar SUPABASE_ANON_KEY',
      checks: { rest_rpc: false, storage_bucket: false }
    };
  }
  if (config.keys.key_role_warning?.startsWith('CRÍTICO')) {
    return {
      ok: false,
      reachable: false,
      reason: config.keys.key_role_warning,
      checks: { rest_rpc: false, storage_bucket: false }
    };
  }

  const checks = { rest_rpc: false, storage_bucket: false, rpc_payload: null };
  try {
    const rpc = await callSupabaseRpc(config, 'rpc_healthcheck', 'legaltech_healthcheck', {}, actorId);
    if (rpc.ok) {
      checks.rest_rpc = true;
      checks.rpc_payload = rpc.data;
      checks.rpc_via = rpc.via;
    } else {
      checks.rest_error = `HTTP ${rpc.status}: ${String(rpc.error || '').slice(0, 140)}`;
    }

    const bucketRes = await fetch(`${config.url}/storage/v1/bucket/${encodeURIComponent(config.bucket)}`, {
      method: 'GET',
      headers: buildSupabaseHeaders(config, { contentType: null, actorId }),
      signal: AbortSignal.timeout(6000)
    });
    if (bucketRes.ok) {
      const bData = await bucketRes.json().catch(() => ({}));
      checks.storage_bucket = bData.public === false;
      checks.bucket_public = Boolean(bData.public);
    } else {
      checks.storage_error = `HTTP ${bucketRes.status}`;
    }

    const ok = checks.rest_rpc && checks.storage_bucket;
    return {
      ok,
      reachable: true,
      reason: ok
        ? `Conectado a ${config.url} (${checks.rpc_via}) y bucket privado ${config.bucket} verificado`
        : `Servidor ${config.url} alcanzado; conector v0.5 obsoleto. NO ejecute la migración v0.5; consulte docs/SUPABASE_V06_DESPLIEGUE.md`,
      checks
    };
  } catch (err) {
    return {
      ok: false,
      reachable: false,
      reason: `No se pudo conectar desde este entorno a ${config.url}: ${err.message}`,
      checks
    };
  }
}

export async function pushBundleToSupabase() {
  return { ok: false, reason: 'BLOQUEADO: sincronización de escritura deshabilitada hasta validar Supabase Auth, RLS y controles por expediente.' };
}

export async function pullStateFromSupabase() {
  return { ok: false, reason: 'BLOQUEADO: sincronización de lectura deshabilitada hasta validar identidad y autorización por expediente.' };
}

export async function mirrorDocumentToSupabaseStorage() {
  return { mirrored: false, provider: 'local', objectPath: null,
    warning: 'Replicación de archivos a Supabase bloqueada preventivamente en v0.5.1.' };
}

export function buildSupabaseExportBundle(firmIdOverride) {
  const firm = one('SELECT * FROM firms LIMIT 1') || {
    id: firmIdOverride || DEFAULT_FIRM_ID,
    name: '777Abogados S.A.S. (Laboratorio Demo)',
    nit: '900000777-0',
    supabase_project_ref: 'wwiyzwsgtwctuyxgjyjj'
  };
  const firmId = firmIdOverride || firm.id;

  const users = all('SELECT id, name AS full_name, email, role, active, supabase_uid, created_at FROM users').map(u => ({
    ...u,
    firm_id: firmId,
    active: u.active === 1
  }));
  const clients = all('SELECT id, name AS display_name, privacy_basis, intake_lawyer_id, created_by, created_at FROM clients').map(c => ({
    ...c,
    firm_id: firmId
  }));
  const cases = all('SELECT id, code, client_id, title, specialty, case_number AS external_case_number, status, owner_id, created_at FROM cases').map(c => ({
    ...c,
    firm_id: firmId
  }));
  const case_members = all('SELECT case_id, user_id, reserved_access, assigned_by FROM case_members').map(m => ({
    ...m,
    firm_id: firmId,
    reserved_access: m.reserved_access === 1
  }));
  const documents = all('SELECT id, case_id, title, classification, original_name, mime_type, sha256, size_bytes, storage_provider, storage_key, supabase_object_path, uploaded_by AS created_by, created_at FROM documents').map(d => ({
    ...d,
    firm_id: firmId
  }));
  const case_events = all('SELECT id, case_id, event_type, title, event_date AS event_on, classification, notes, document_id AS source_document_id, created_by, created_at FROM case_events').map(e => ({
    ...e,
    firm_id: firmId
  }));
  const deadlines = all('SELECT id, case_id, title, due_date AS due_on, source_note, trigger_date, notification_method, rule_reference, assigned_to, created_by, validated_by AS reviewed_by, validated_at AS reviewed_at, validation_note AS review_note, completed_at, completed_by, completion_note, created_at FROM deadlines').map(d => ({
    ...d,
    firm_id: firmId
  }));
  const privacy_records = all('SELECT id, client_id, record_type, basis_or_purpose, channel, status, evidence_document_id, recorded_by, recorded_at FROM privacy_records').map(p => ({
    ...p,
    firm_id: firmId
  }));
  const legal_sources = all('SELECT * FROM legal_sources').map(s => ({
    ...s,
    firm_id: firmId
  }));
  const legal_passages = all('SELECT * FROM legal_passages').map(p => ({
    ...p,
    firm_id: firmId
  }));
  const case_legal_references = all('SELECT * FROM case_legal_references').map(r => ({
    ...r,
    firm_id: firmId
  }));
  const document_extractions = all('SELECT document_id, case_id, text_body, extraction_method, truncated, file_sha256, extracted_by, extracted_at FROM document_extractions').map(x => ({
    ...x,
    firm_id: firmId,
    truncated: x.truncated === 1
  }));
  const analysis_facts = all('SELECT * FROM analysis_facts').map(f => ({
    ...f,
    firm_id: firmId
  }));
  const analysis_drafts = all('SELECT * FROM analysis_drafts').map(d => ({
    ...d,
    firm_id: firmId
  }));
  const draft_evidence_snapshots = all('SELECT * FROM draft_evidence_snapshots').map(s => ({
    ...s,
    firm_id: firmId
  }));

  const tables = {
    firms: [{ id: firmId, name: firm.name, nit: firm.nit, created_at: firm.created_at }],
    users,
    clients,
    cases,
    case_members,
    documents,
    case_events,
    deadlines,
    privacy_records,
    legal_sources,
    legal_passages,
    case_legal_references,
    document_extractions,
    analysis_facts,
    analysis_drafts,
    draft_evidence_snapshots
  };

  const canonical = JSON.stringify(tables);
  const sha256 = createHash('sha256').update(canonical).digest('hex');

  return {
    schema: 'legaltech',
    target_migration: 'supabase/migrations/20261029060000_777_v06_secure_auth_rls.sql',
    version: '0.5.1',
    project_ref: (config.url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co$/)?.[1] || null,
    exported_at: new Date().toISOString(),
    firm_id: firmId,
    bundle_sha256: sha256,
    counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
    tables
  };
}

export async function handleSupabaseAndPrivacyRoutes(ctx) {
  const { req, res, pathname, user, ip, send, readJson, requiredStr, optionalStr, visibleClient, audit, fail } = ctx;
  const reply = (status, data) => { send(res, status, data); return true; };

  // 1. Rutas de Privacidad y Habeas Data (Ley 1581 de 2012) por cliente
  const privacyMatch = pathname.match(/^\/api\/clients\/([a-zA-Z0-9-]+)\/privacy$/);
  if (privacyMatch) {
    const clientId = privacyMatch[1];
    if (!visibleClient(clientId, user)) fail(404, 'Cliente no disponible');
    const client = one('SELECT id, name, privacy_basis, intake_lawyer_id, created_by FROM clients WHERE id=?', clientId);
    if (req.method === 'GET') {
      const items = all(`SELECT p.id, p.client_id, p.record_type, p.basis_or_purpose, p.channel, p.status,
        p.evidence_document_id, p.recorded_at, u.name AS author_name
        FROM privacy_records p JOIN users u ON u.id = p.recorded_by
        WHERE p.client_id = ? ORDER BY p.recorded_at DESC, p.id`, clientId);
      audit(user.id, 'list_privacy', 'client', clientId, 'success', ip);
      return reply(200, {
        client: { id: client.id, name: client.name, privacy_basis: client.privacy_basis },
        items,
        lawReference: 'Ley 1581 de 2012 · Registro interno de autorización, consultas y reclamos'
      });
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      const recordType = requiredStr(body.record_type, 'tipo de registro', 40);
      if (!PRIVACY_TYPES.includes(recordType)) fail(400, 'Tipo de registro de privacidad inválido');
      const basisOrPurpose = requiredStr(body.basis_or_purpose, 'finalidad o detalle de la solicitud', 1200);
      if (basisOrPurpose.length < 15) fail(400, 'Describa el soporte o finalidad con al menos 15 caracteres');
      const channel = optionalStr(body.channel, 'canal', 30) || 'escrito';
      if (!PRIVACY_CHANNELS.includes(channel)) fail(400, 'Canal de recepción inválido');
      const status = optionalStr(body.status, 'estado', 30) || 'registrado';
      if (!PRIVACY_STATUSES.includes(status)) fail(400, 'Estado de trámite inválido');
      const evidenceDocId = optionalStr(body.evidence_document_id, 'documento de soporte', 70);
      if (evidenceDocId) {
        const doc = one(`SELECT d.id FROM documents d JOIN cases c ON c.id=d.case_id JOIN case_members m ON m.case_id=c.id
          WHERE d.id=? AND c.client_id=? AND m.user_id=?`, evidenceDocId, clientId, user.id);
        if (!doc) fail(404, 'Documento de soporte no vinculado a este cliente');
      }
      if (['autorizacion', 'otra_base'].includes(recordType) && user.role !== 'abogado' && client.created_by !== user.id) {
        fail(403, 'Solo un abogado o quien recepcionó al cliente puede registrar la base de tratamiento');
      }
      const id = randomUUID();
      let updatedBasis = client.privacy_basis;
      transaction(() => {
        run(`INSERT INTO privacy_records(id, client_id, record_type, basis_or_purpose, channel, status, evidence_document_id, recorded_by)
          VALUES(?,?,?,?,?,?,?,?)`, id, clientId, recordType, basisOrPurpose, channel, status, evidenceDocId, user.id);
        if (['autorizacion', 'otra_base'].includes(recordType)) {
          updatedBasis = recordType;
          run('UPDATE clients SET privacy_basis=? WHERE id=?', updatedBasis, clientId);
        }
        audit(user.id, 'record_privacy_' + recordType, 'privacy_record', id, 'success', ip, `Cliente ${clientId}; base=${updatedBasis}`);
      });
      return reply(201, { id, client_id: clientId, record_type: recordType, privacy_basis: updatedBasis });
    }
  }

  // 2. Vinculación de usuario local con UID de Supabase Auth (`auth.users.id`)
  const linkMatch = pathname.match(/^\/api\/users\/([a-zA-Z0-9-]+)\/supabase-link$/);
  if (linkMatch && req.method === 'POST') {
    if (user.role !== 'abogado') fail(403, 'Solo abogados pueden vincular identidades de Supabase Auth');
    fail(423, 'Vinculación manual de UID bloqueada hasta verificar Supabase Auth y autorización del administrador.');
    const targetId = linkMatch[1];
    const targetUser = one('SELECT id, email FROM users WHERE id=?', targetId);
    if (!targetUser) fail(404, 'Usuario no encontrado');
    const body = await readJson(req);
    const supabaseUid = requiredStr(body.supabase_uid, 'UUID de Supabase Auth', 60).toLowerCase();
    if (!UUID_RE.test(supabaseUid)) fail(400, 'El identificador de Supabase Auth debe ser un UUID válido');
    const conflict = one('SELECT id FROM users WHERE supabase_uid=? AND id<>?', supabaseUid, targetId);
    if (conflict) fail(409, 'Ese UUID de Supabase Auth ya está asignado a otro usuario');
    run('UPDATE users SET supabase_uid=? WHERE id=?', supabaseUid, targetId);
    audit(user.id, 'link_supabase_uid', 'user', targetId, 'success', ip, supabaseUid);
    return reply(200, { ok: true, user_id: targetId, supabase_uid: supabaseUid });
  }

  // 3. Rutas de administración, sincronización y verificación de Supabase (`/api/supabase/*`)
  if (!pathname.startsWith('/api/supabase')) return false;

  const config = loadSupabaseConfig();

  if (req.method === 'GET' && pathname === '/api/supabase/status') {
    const firm = one('SELECT id, name, nit, supabase_project_ref, created_at FROM firms LIMIT 1');
    const dbVersion = one('PRAGMA user_version')?.user_version || 0;
    const counts = one(`SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM clients) AS clients,
      (SELECT COUNT(*) FROM cases) AS cases,
      (SELECT COUNT(*) FROM documents) AS documents,
      (SELECT COUNT(*) FROM privacy_records) AS privacy_records,
      (SELECT COUNT(*) FROM legal_sources) AS legal_sources,
      (SELECT COUNT(*) FROM analysis_facts) AS analysis_facts,
      (SELECT COUNT(*) FROM analysis_drafts) AS analysis_drafts,
      (SELECT COUNT(*) FROM supabase_sync_log) AS sync_logs`);
    const recentSyncs = user.role === 'abogado'
      ? all(`SELECT s.id, s.entity_type, s.operation, s.status, s.detail, s.created_at, u.name AS actor_name
             FROM supabase_sync_log s JOIN users u ON u.id = s.triggered_by
             ORDER BY s.created_at DESC LIMIT 15`)
      : [];
    const usersMapping = user.role === 'abogado'
      ? all('SELECT id, name, email, role, supabase_uid FROM users WHERE active=1 ORDER BY role, name')
      : [];

    return reply(200, {
      version: '0.6.0',
      sqlite_user_version: dbVersion,
      configured: config.configured,
      mode: config.mode,
      storage_mode: config.storageMode,
      project_url: config.url,
      project_ref: (config.url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co$/)?.[1] || null,
      url_validation: config.urlCheck,
      schema: config.schema,
      bucket: config.bucket,
      firm: firm || { id: config.firmId, name: '777Abogados S.A.S.', supabase_project_ref: null },
      keys: config.keys,
      migration_file: 'supabase/migrations/20261029060000_777_v06_secure_auth_rls.sql',
      cli_migration_file: 'supabase/migrations/20261029060000_777_v06_secure_auth_rls.sql',
      counts,
      users_mapping: usersMapping,
      recent_syncs: recentSyncs,
      security_checklist: [
        { id: 'remote_migration', label: 'Migración revisada y ejecutada en el proyecto correcto', ready: false },
        { id: 'jwt_auth', label: 'Supabase Auth con tokens verificados, sin identidad mediante cabeceras', ready: false },
        { id: 'rls_test', label: 'RLS probado con usuarios de perfiles distintos', ready: false },
        { id: 'storage_test', label: 'Storage validado con políticas de descarga y escritura', ready: false },
        { id: 'remote_sync', label: 'Sincronización bidireccional habilitada', ready: false }
      ]
    });
  }

  if (user.role !== 'abogado') {
    fail(403, 'Las operaciones de migración y sincronización de Supabase requieren perfil de abogado');
  }

  if (req.method === 'GET' && pathname === '/api/supabase/migration.sql') {
    fail(410, 'La migración v0.5 fue retirada por seguridad. Use la guía de despliegue y la migración candidata v0.6 después de auditoría.');
  }

  if (req.method === 'POST' && pathname === '/api/supabase/ping') {
    const result = await pingSupabase(config, user.id);
    const syncId = randomUUID();
    transaction(() => {
      run(`INSERT INTO supabase_sync_log(id, entity_type, entity_id, operation, status, detail, triggered_by)
        VALUES(?,?,?,?,?,?,?)`, syncId, 'supabase_project', config.url || 'unconfigured', 'ping', result.ok ? 'sincronizado' : 'error', result.reason, user.id);
      audit(user.id, 'supabase_ping', 'supabase', syncId, result.ok ? 'success' : 'denied', ip, result.reason);
    });
    return reply(200, result);
  }

  if (req.method === 'POST' && pathname === '/api/supabase/push') {
    fail(423, 'Sincronización Push suspendida por motivos de seguridad. No se han enviado datos.');
  }
  if (req.method === 'POST' && pathname === '/api/supabase/pull') {
    fail(423, 'Sincronización Pull suspendida por motivos de seguridad. No se han descargado datos.');
  }
  if (req.method === 'POST' && pathname === '/api/supabase/export-bundle') {
    fail(423, 'Exportación global bloqueada hasta contar con autorización administrativa, segregación por expediente y control de descarga.');
  }
  fail(404, 'Ruta de Supabase no encontrada');
}
