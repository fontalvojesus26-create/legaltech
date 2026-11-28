-- 777 LEGALTECH v0.2 · Migración adicional al modelo de destino PostgreSQL 15+.
-- PROTOTIPO DE DISEÑO: no aplicado a PostgreSQL en esta entrega.
-- Ejecutar DESPUÉS de 001, con un rol migrador y previa revisión DBA.
BEGIN;
CREATE TABLE legaltech.case_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL,
 event_type text NOT NULL CHECK(event_type IN ('notificacion','audiencia','providencia','radicacion','prueba','otra')),
 title text NOT NULL,
 event_on date NOT NULL,
 classification text NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 notes text NOT NULL,
 source_document_id uuid REFERENCES legaltech.documents(id),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE INDEX idx_case_events_case_date ON legaltech.case_events(firm_id,case_id,event_on DESC);
ALTER TABLE legaltech.deadlines ADD COLUMN assigned_to uuid REFERENCES legaltech.users(id);
ALTER TABLE legaltech.deadlines ADD COLUMN completed_at timestamptz;
ALTER TABLE legaltech.deadlines ADD COLUMN completed_by uuid REFERENCES legaltech.users(id);
ALTER TABLE legaltech.deadlines ADD COLUMN completion_note text;
ALTER TABLE legaltech.case_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY case_events_read ON legaltech.case_events FOR SELECT USING (
 firm_id=legaltech.firm_id() AND legaltech.can_read_document(case_id,classification));
CREATE POLICY case_events_insert ON legaltech.case_events FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND legaltech.can_write_document(case_id,classification)
 AND created_by=legaltech.actor_id());
-- REQUIERE endurecer además los privilegios directos sobre deadlines:
-- no permitir al rol API modificar libremente completed_at/completed_by/reviewed_at.
-- Implementar funciones SECURITY DEFINER acotadas + REVOKE UPDATE columnas sensibles.
COMMIT;
