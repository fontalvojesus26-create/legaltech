-- v0.2 · Actualización incremental de SQLite local.
-- Ejecutar una sola vez mediante src/schema.mjs (PRAGMA user_version).
CREATE TABLE case_events (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES cases(id),
 event_type TEXT NOT NULL CHECK(event_type IN ('notificacion','audiencia','providencia','radicacion','prueba','otra')),
 title TEXT NOT NULL,
 event_date TEXT NOT NULL,
 classification TEXT NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 notes TEXT NOT NULL,
 document_id TEXT REFERENCES documents(id),
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_case_events_case ON case_events(case_id,event_date DESC);
ALTER TABLE deadlines ADD COLUMN trigger_date TEXT;
ALTER TABLE deadlines ADD COLUMN notification_method TEXT;
ALTER TABLE deadlines ADD COLUMN rule_reference TEXT;
ALTER TABLE deadlines ADD COLUMN assigned_to TEXT REFERENCES users(id);
ALTER TABLE deadlines ADD COLUMN completed_by TEXT REFERENCES users(id);
ALTER TABLE deadlines ADD COLUMN completion_note TEXT;
CREATE INDEX idx_deadlines_assigned_to ON deadlines(assigned_to,due_date);
