-- v0.2 · Asignación de cliente en recepción (sin abrir acceso global).
ALTER TABLE clients ADD COLUMN intake_lawyer_id TEXT REFERENCES users(id);
CREATE INDEX idx_clients_intake_lawyer ON clients(intake_lawyer_id);
ALTER TABLE audit_events ADD COLUMN details TEXT;
