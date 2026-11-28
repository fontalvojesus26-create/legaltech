-- v0.5: Paridad local SQLite con el esquema Supabase (`firms`, `privacy_records`, `storage_provider` y cola de sincronización).
-- Proyecto vinculado: wwiyzwsgtwctuyxgjyjj

CREATE TABLE IF NOT EXISTS firms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nit TEXT,
  supabase_project_ref TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO firms(id, name, nit, supabase_project_ref)
VALUES ('00000000-0000-4000-8000-000000000777', '777Abogados S.A.S. (Laboratorio Demo)', '900000777-0', 'wwiyzwsgtwctuyxgjyjj');

ALTER TABLE users ADD COLUMN firm_id TEXT REFERENCES firms(id);
UPDATE users SET firm_id = '00000000-0000-4000-8000-000000000777' WHERE firm_id IS NULL;
ALTER TABLE users ADD COLUMN supabase_uid TEXT;

ALTER TABLE documents ADD COLUMN storage_provider TEXT NOT NULL DEFAULT 'local' CHECK(storage_provider IN ('local','supabase_storage'));
ALTER TABLE documents ADD COLUMN supabase_object_path TEXT;

CREATE TABLE IF NOT EXISTS privacy_records (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  record_type TEXT NOT NULL CHECK(record_type IN ('autorizacion','consulta','reclamo','supresion','rectificacion','otra_base')),
  basis_or_purpose TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'escrito' CHECK(channel IN ('escrito','correo','presencial','portal','otro')),
  status TEXT NOT NULL DEFAULT 'registrado' CHECK(status IN ('registrado','en_tramite','atendido')),
  evidence_document_id TEXT REFERENCES documents(id),
  recorded_by TEXT NOT NULL REFERENCES users(id),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_privacy_records_client ON privacy_records(client_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS supabase_sync_log (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('export_bundle','ping','storage_mirror','rls_check','push_sync','pull_sync')),
  status TEXT NOT NULL CHECK(status IN ('pendiente','sincronizado','error')),
  detail TEXT,
  triggered_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_supabase_sync_created ON supabase_sync_log(created_at DESC);
