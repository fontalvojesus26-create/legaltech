-- v0.2 diseño PostgreSQL pendiente de ejecución y revisión del DBA.
BEGIN;
ALTER TABLE legaltech.clients ADD COLUMN intake_lawyer_id uuid;
ALTER TABLE legaltech.clients ADD CONSTRAINT fk_clients_intake_lawyer
 FOREIGN KEY(firm_id,intake_lawyer_id) REFERENCES legaltech.users(firm_id,id);
CREATE INDEX idx_clients_intake_lawyer ON legaltech.clients(intake_lawyer_id);
-- Se extiende la política de lectura para el abogado receptor designado.
DROP POLICY clients_read ON legaltech.clients;
CREATE POLICY clients_read ON legaltech.clients FOR SELECT USING (
 firm_id=legaltech.firm_id() AND (
 created_by=legaltech.actor_id() OR intake_lawyer_id=legaltech.actor_id()
 OR EXISTS(SELECT 1 FROM legaltech.cases c WHERE c.client_id=clients.id AND legaltech.is_member(c.id))));
-- La asignación de recepción debe cambiarse únicamente mediante una función de servicio
-- que compruebe autoría del registro, rol abogado del destinatario, misma firma y
-- ausencia de expedientes previos. No conceder UPDATE general de clients al rol API.
ALTER TABLE legaltech.audit_events ADD COLUMN details text;
COMMIT;
