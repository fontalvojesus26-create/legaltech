-- SOLO DEMOSTRACIÓN LOCAL. No utilizar datos reales ni desplegar públicamente.
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('abogado','auxiliar','secretaria')),
 password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clients (
 id TEXT PRIMARY KEY, name TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id),
 privacy_basis TEXT NOT NULL DEFAULT 'pendiente' CHECK(privacy_basis IN ('pendiente','autorizacion','otra_base')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS cases (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
 specialty TEXT NOT NULL, case_number TEXT, client_id TEXT NOT NULL REFERENCES clients(id),
 owner_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, status TEXT NOT NULL DEFAULT 'activo'
);
CREATE TABLE IF NOT EXISTS case_members (
 case_id TEXT NOT NULL REFERENCES cases(id), user_id TEXT NOT NULL REFERENCES users(id),
 reserved_access INTEGER NOT NULL DEFAULT 0 CHECK(reserved_access IN (0,1)),
 assigned_by TEXT NOT NULL REFERENCES users(id),
 PRIMARY KEY(case_id,user_id)
);
CREATE TABLE IF NOT EXISTS documents (
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
 title TEXT NOT NULL, classification TEXT NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 original_name TEXT NOT NULL, mime_type TEXT NOT NULL,
 sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
 storage_key TEXT NOT NULL UNIQUE, uploaded_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS deadlines (
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id), title TEXT NOT NULL,
 due_date TEXT NOT NULL, source_note TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id), validated_by TEXT REFERENCES users(id),
 validation_note TEXT, validated_at TEXT,
 completed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS audit_events (
 id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL,
 entity_type TEXT NOT NULL, entity_id TEXT, result TEXT NOT NULL,
 ip TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_case_members_user ON case_members(user_id);
CREATE INDEX IF NOT EXISTS idx_cases_client ON cases(client_id);
CREATE INDEX IF NOT EXISTS idx_deadlines_case ON deadlines(case_id,due_date);
CREATE INDEX IF NOT EXISTS idx_documents_case ON documents(case_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE TRIGGER IF NOT EXISTS audit_immutable_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'Audit log is immutable'); END;
CREATE TRIGGER IF NOT EXISTS audit_immutable_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'Audit log is immutable'); END;
