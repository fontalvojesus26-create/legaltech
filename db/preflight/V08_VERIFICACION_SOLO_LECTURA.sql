-- 777 LEGALTECH v0.8 | DIAGNÓSTICO READ ONLY / SOLO LECTURA
-- Ejecutar SOLO en el proyecto correcto y en staging, después de aplicar y verificar v0.6/v0.7.
-- NO aplica migraciones, NO crea usuarios y NO lee contenido documental ni datos de clientes.
-- Un resultado true NO certifica seguridad: requiere pruebas RLS como usuarios con MFA real.
WITH required_tables(name) AS (
 VALUES ('lt6_staff'),('lt6_clients'),('lt6_cases'),('lt6_members'),
        ('lt6_deadlines'),('lt6_documents'),('lt7_events')
), table_state AS (
 SELECT t.name, c.oid, c.relrowsecurity, c.relforcerowsecurity,
   coalesce(has_table_privilege('anon',c.oid,'SELECT'),false) AS anon_select,
   coalesce(has_table_privilege('anon',c.oid,'INSERT'),false) AS anon_insert,
   coalesce(has_table_privilege('anon',c.oid,'UPDATE'),false) AS anon_update,
   coalesce(has_table_privilege('anon',c.oid,'DELETE'),false) AS anon_delete
 FROM required_tables t
 LEFT JOIN pg_namespace n ON n.nspname='public'
 LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=t.name AND c.relkind IN ('r','p')
)
SELECT 'tabla_'||name AS comprobacion,
       (oid IS NOT NULL AND coalesce(relrowsecurity,false)
        AND NOT (anon_select OR anon_insert OR anon_update OR anon_delete)) AS cumple,
       CASE WHEN oid IS NULL THEN 'Tabla no instalada' WHEN NOT relrowsecurity THEN 'RLS desactivado'
            WHEN anon_select OR anon_insert OR anon_update OR anon_delete THEN 'Anon tiene permisos'
            ELSE 'Verificar políticas por perfil' END AS observacion
FROM table_state
UNION ALL
SELECT 'mfa_aal2_firm',
       exists(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='lt_private' AND p.proname='my_firm'
              AND pg_get_functiondef(p.oid) LIKE '%aal2%'),
       'Comprobación textual del helper, no prueba de autenticación real'
UNION ALL
SELECT 'mfa_aal2_role',
       exists(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='lt_private' AND p.proname='my_role'
              AND pg_get_functiondef(p.oid) LIKE '%aal2%'),
       'Comprobación textual del helper, no prueba de autenticación real'
UNION ALL
SELECT 'bucket_privado',
       exists(SELECT 1 FROM storage.buckets b
              WHERE b.id='777-legaltech-v06' AND b.public=false),
       'Confirmar políticas de storage.objects con usuarios de prueba'
UNION ALL
SELECT 'documentos_sin_update_delete',
       exists(SELECT 1 FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid
              WHERE n.nspname='public' AND c.relname='lt6_documents'
              AND NOT has_table_privilege('authenticated',c.oid,'UPDATE')
              AND NOT has_table_privilege('authenticated',c.oid,'DELETE')),
       'No valida funciones privilegiadas ajenas a la tabla'
ORDER BY comprobacion;
