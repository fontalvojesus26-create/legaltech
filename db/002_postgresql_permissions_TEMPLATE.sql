-- PLANTILLA para DBA: ajustar nombre del rol con su propia gestión de credenciales.
-- Ejecutar DESPUÉS de 001 y de crear el rol legaltech_app SIN SUPERUSER / BYPASSRLS.
-- Importante: SECURITY DEFINER funciona con el propietario de migración, distinto de la app.
BEGIN;
REVOKE ALL ON SCHEMA legaltech FROM PUBLIC;
GRANT USAGE ON SCHEMA legaltech TO legaltech_app;
GRANT SELECT ON legaltech.users,legaltech.clients,legaltech.cases,legaltech.case_members,
 legaltech.documents,legaltech.document_versions,legaltech.deadlines,
 legaltech.privacy_records,legaltech.audit_events TO legaltech_app;
GRANT INSERT ON legaltech.clients,legaltech.cases,legaltech.case_members,
 legaltech.documents,legaltech.document_versions,legaltech.deadlines,
 legaltech.privacy_records,legaltech.audit_events TO legaltech_app;
GRANT UPDATE ON legaltech.case_members,legaltech.deadlines TO legaltech_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA legaltech TO legaltech_app;
-- Ningún permiso DELETE, ni UPDATE sobre bitácora/documentos/versiones.
COMMIT;
