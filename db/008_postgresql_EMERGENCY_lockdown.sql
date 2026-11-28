-- 777 LEGALTECH — CONTENCIÓN SI SE EJECUTÓ ANTES EL SQL INSEGURO DE v0.5
-- REVISAR CON ADMINISTRADOR DB ANTES DE EJECUTAR. No elimina datos.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.legaltech_sync_bundle(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.legaltech_pull_state(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION legaltech.rpc_sync_bundle(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION legaltech.rpc_pull_state(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA legaltech FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA legaltech FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA legaltech FROM anon;
DROP POLICY IF EXISTS legaltech_storage_insert ON storage.objects;
COMMIT;
-- ACL REVOKE no suprime privilegios heredados (PUBLIC) en objetos que no
-- coincidan. Confirmar con has_function_privilege y pruebas con JWT anon.
