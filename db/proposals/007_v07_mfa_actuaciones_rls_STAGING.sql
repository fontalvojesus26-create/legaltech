-- 777 LEGALTECH v0.7 | PROPOSAL STAGING ONLY — no ejecutado.
-- Precondiciones: v0.6 aplicada correctamente, copia de seguridad, pruebas con usuarios de 3 roles.
-- El archivo está FUERA de supabase/migrations intencionalmente hasta validar contra PostgreSQL.
BEGIN;

-- Acceso protegido a la firma, validado por Supabase (JWT verificado) con factor TOTP AAL2.
-- No usar user_metadata, cabeceras cliente ni claims de rol no verificados.
CREATE OR REPLACE FUNCTION lt_private.my_firm() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT s.firm_id FROM public.lt6_staff s
 WHERE s.user_id=(select auth.uid()) AND s.active=true
 AND (select auth.jwt()->>'aal')='aal2'
 AND coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
 LIMIT 1
$$;
CREATE OR REPLACE FUNCTION lt_private.my_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT s.role FROM public.lt6_staff s
 WHERE s.user_id=(select auth.uid()) AND s.active=true
 AND (select auth.jwt()->>'aal')='aal2'
 AND coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
 LIMIT 1
$$;

-- Datos del personal: recepción consulta abogados activos; demás perfiles ven solo su registro.
DROP POLICY IF EXISTS lt6_staff_read ON public.lt6_staff;
CREATE POLICY lt6_staff_read ON public.lt6_staff FOR SELECT TO authenticated
USING (firm_id=lt_private.my_firm() AND
       (user_id=(select auth.uid()) OR lt_private.my_role()='abogado' OR (role='abogado' AND active=true)));

-- Evitar abrir un expediente a un cliente de la misma firma sin vínculo legítimo.
DROP POLICY IF EXISTS lt6_cases_insert ON public.lt6_cases;
CREATE POLICY lt6_cases_insert ON public.lt6_cases FOR INSERT TO authenticated
WITH CHECK (
 firm_id=lt_private.my_firm() AND owner_id=(select auth.uid()) AND lt_private.my_role()='abogado'
 AND EXISTS (
  SELECT 1 FROM public.lt6_clients c WHERE c.id=client_id AND c.firm_id=lt6_cases.firm_id
  AND (c.created_by=(select auth.uid()) OR c.intake_lawyer_id=(select auth.uid()))
 )
);

-- Nueva bitácora procesal: solo inserciones, sin edición/borrado silencioso.
CREATE TABLE IF NOT EXISTS public.lt7_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id) ON DELETE RESTRICT,
 case_id uuid NOT NULL,
 event_on date NOT NULL,
 kind text NOT NULL CHECK (kind IN ('notificacion','audiencia','providencia','radicacion','prueba','otra')),
 summary text NOT NULL CHECK (char_length(summary) BETWEEN 5 AND 500),
 classification text NOT NULL CHECK (classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS lt7_events_case_date_idx ON public.lt7_events(case_id,event_on DESC);
ALTER TABLE public.lt7_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt7_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt7_events TO authenticated;
DROP POLICY IF EXISTS lt7_events_read ON public.lt7_events;
CREATE POLICY lt7_events_read ON public.lt7_events FOR SELECT TO authenticated
USING (firm_id=lt_private.my_firm() AND lt_private.can_read_document(case_id,classification));
DROP POLICY IF EXISTS lt7_events_insert ON public.lt7_events;
CREATE POLICY lt7_events_insert ON public.lt7_events FOR INSERT TO authenticated
WITH CHECK (firm_id=lt_private.my_firm() AND created_by=(select auth.uid())
 AND lt_private.can_write_document(case_id,classification));
DROP TRIGGER IF EXISTS lt7_event_audit ON public.lt7_events;
CREATE TRIGGER lt7_event_audit AFTER INSERT ON public.lt7_events
 FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();

-- Seguridad de funciones auxiliares: acceso por esquema no expuesto, con privilegios mínimos.
REVOKE EXECUTE ON FUNCTION lt_private.my_firm(),lt_private.my_role() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION lt_private.my_firm(),lt_private.my_role() TO authenticated;
COMMIT;
