-- 777 LEGALTECH v0.9 · reviewed for empty project wwiyzwsgtwctuyxgjyjj
BEGIN;
CREATE SCHEMA IF NOT EXISTS lt_private;
REVOKE ALL ON SCHEMA lt_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA lt_private TO authenticated;

CREATE TABLE IF NOT EXISTS public.lt6_firms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 150),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lt6_staff (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id) ON DELETE RESTRICT,
 display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 180),
 role text NOT NULL CHECK (role IN ('abogado','auxiliar','secretaria')),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id, user_id)
);
CREATE INDEX IF NOT EXISTS lt6_staff_firm_idx ON public.lt6_staff(firm_id);
CREATE TABLE IF NOT EXISTS public.lt6_clients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 200),
 privacy_basis text NOT NULL DEFAULT 'pendiente' CHECK (privacy_basis IN ('pendiente','autorizacion','otra_base')),
 created_by uuid NOT NULL,
 intake_lawyer_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id, created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id, intake_lawyer_id) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX IF NOT EXISTS lt6_clients_creator_idx ON public.lt6_clients(created_by);
CREATE TABLE IF NOT EXISTS public.lt6_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 client_id uuid NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 250),
 external_number text,
 specialty text NOT NULL CHECK (specialty IN ('disciplinario','penal','penal_militar','administrativo','constitucional','seguridad_social','otro')),
 owner_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'activo' CHECK (status IN ('activo','suspendido','cerrado')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,client_id) REFERENCES public.lt6_clients(firm_id,id),
 FOREIGN KEY(firm_id,owner_id) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX IF NOT EXISTS lt6_cases_owner_idx ON public.lt6_cases(owner_id);
CREATE TABLE IF NOT EXISTS public.lt6_members (
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 case_id uuid NOT NULL,
 user_id uuid NOT NULL,
 reserved_access boolean NOT NULL DEFAULT false,
 assigned_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(case_id,user_id),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id) ON DELETE CASCADE,
 FOREIGN KEY(firm_id,user_id) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,assigned_by) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX IF NOT EXISTS lt6_members_user_idx ON public.lt6_members(user_id);
CREATE TABLE IF NOT EXISTS public.lt6_deadlines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 case_id uuid NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 250),
 trigger_on date,
 due_on date NOT NULL,
 notification_method text,
 rule_reference text NOT NULL CHECK (char_length(rule_reference) BETWEEN 2 AND 500),
 computation_note text,
 created_by uuid NOT NULL,
 reviewed_by uuid,
 reviewed_at timestamptz,
 completed_at timestamptz,
 completed_by uuid,
 completion_note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,completed_by) REFERENCES public.lt6_staff(firm_id,user_id),
 CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL)),
 CHECK (completed_at IS NULL OR (reviewed_at IS NOT NULL AND completed_by IS NOT NULL AND length(coalesce(completion_note,'')) >= 5))
);
CREATE INDEX IF NOT EXISTS lt6_deadlines_case_idx ON public.lt6_deadlines(case_id,due_on);
CREATE TABLE IF NOT EXISTS public.lt6_documents (
 id uuid PRIMARY KEY,
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 case_id uuid NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 250),
 classification text NOT NULL CHECK (classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 object_path text NOT NULL UNIQUE,
 mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
 size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
 sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 CHECK (object_path LIKE firm_id::text || '/' || case_id::text || '/' || id::text || '/%')
);
CREATE INDEX IF NOT EXISTS lt6_documents_case_idx ON public.lt6_documents(case_id);

-- Helpers estrechos; se ubican en esquema NO expuesto en Data API.
CREATE OR REPLACE FUNCTION lt_private.my_firm() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT firm_id FROM public.lt6_staff WHERE user_id=(select auth.uid()) AND active=true LIMIT 1
$$;
CREATE OR REPLACE FUNCTION lt_private.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT role FROM public.lt6_staff WHERE user_id=(select auth.uid()) AND active=true LIMIT 1
$$;
CREATE OR REPLACE FUNCTION lt_private.is_lawyer(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS(SELECT 1 FROM public.lt6_staff WHERE user_id=p_user AND firm_id=lt_private.my_firm() AND active=true AND role='abogado')
$$;
CREATE OR REPLACE FUNCTION lt_private.is_owner(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT (select auth.uid()) IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.lt6_cases c WHERE c.id=p_case AND c.firm_id=lt_private.my_firm() AND c.owner_id=(select auth.uid()) AND lt_private.my_role()='abogado')
$$;
CREATE OR REPLACE FUNCTION lt_private.is_member(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT (select auth.uid()) IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.lt6_cases c WHERE c.id=p_case AND c.firm_id=lt_private.my_firm()
 AND (c.owner_id=(select auth.uid()) OR EXISTS(SELECT 1 FROM public.lt6_members m WHERE m.case_id=c.id AND m.firm_id=c.firm_id AND m.user_id=(select auth.uid()))))
$$;
CREATE OR REPLACE FUNCTION lt_private.can_read_document(p_case uuid, p_class text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT lt_private.is_member(p_case) AND CASE
 WHEN lt_private.my_role()='abogado' THEN true
 WHEN lt_private.my_role()='secretaria' THEN p_class='administrativo'
 WHEN lt_private.my_role()='auxiliar' THEN p_class IN ('administrativo','trabajo') OR
   (p_class='reservado' AND EXISTS(SELECT 1 FROM public.lt6_members m WHERE m.case_id=p_case AND m.user_id=(select auth.uid()) AND m.reserved_access=true))
 ELSE false END
$$;
CREATE OR REPLACE FUNCTION lt_private.can_write_document(p_case uuid, p_class text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT lt_private.is_member(p_case) AND CASE
 WHEN lt_private.my_role()='abogado' THEN true
 WHEN lt_private.my_role()='secretaria' THEN p_class='administrativo'
 WHEN lt_private.my_role()='auxiliar' THEN p_class IN ('administrativo','trabajo')
 ELSE false END
$$;

-- Política por tabla y por operación: sin acceso anónimo.
ALTER TABLE public.lt6_firms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_deadlines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt6_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt6_firms, public.lt6_staff, public.lt6_clients, public.lt6_cases,
 public.lt6_members, public.lt6_deadlines, public.lt6_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lt6_staff, public.lt6_clients, public.lt6_cases, public.lt6_members,
 public.lt6_deadlines, public.lt6_documents TO authenticated;
GRANT INSERT ON public.lt6_clients, public.lt6_cases, public.lt6_members,
 public.lt6_deadlines, public.lt6_documents TO authenticated;
GRANT UPDATE ON public.lt6_deadlines TO authenticated;
GRANT DELETE ON public.lt6_members TO authenticated;

CREATE POLICY lt6_staff_read ON public.lt6_staff FOR SELECT TO authenticated
 USING (user_id=(select auth.uid()) OR (firm_id=lt_private.my_firm() AND lt_private.my_role()='abogado'));
CREATE POLICY lt6_clients_read ON public.lt6_clients FOR SELECT TO authenticated
 USING (firm_id=lt_private.my_firm() AND (created_by=(select auth.uid()) OR intake_lawyer_id=(select auth.uid()) OR EXISTS(
 SELECT 1 FROM public.lt6_cases c WHERE c.client_id=lt6_clients.id AND lt_private.is_member(c.id))));
CREATE POLICY lt6_clients_insert ON public.lt6_clients FOR INSERT TO authenticated
 WITH CHECK (firm_id=lt_private.my_firm() AND created_by=(select auth.uid()) AND lt_private.my_role() IN ('abogado','auxiliar','secretaria')
 AND (intake_lawyer_id IS NULL OR lt_private.is_lawyer(intake_lawyer_id)));
CREATE POLICY lt6_cases_read ON public.lt6_cases FOR SELECT TO authenticated
 USING (firm_id=lt_private.my_firm() AND lt_private.is_member(id));
CREATE POLICY lt6_cases_insert ON public.lt6_cases FOR INSERT TO authenticated
 WITH CHECK (firm_id=lt_private.my_firm() AND owner_id=(select auth.uid()) AND lt_private.my_role()='abogado'
 AND EXISTS(SELECT 1 FROM public.lt6_clients c WHERE c.id=client_id AND c.firm_id=lt6_cases.firm_id));
CREATE POLICY lt6_members_read ON public.lt6_members FOR SELECT TO authenticated
 USING (firm_id=lt_private.my_firm() AND (user_id=(select auth.uid()) OR lt_private.is_owner(case_id)));
CREATE POLICY lt6_members_insert ON public.lt6_members FOR INSERT TO authenticated
 WITH CHECK (firm_id=lt_private.my_firm() AND assigned_by=(select auth.uid()) AND lt_private.is_owner(case_id)
 AND EXISTS(SELECT 1 FROM public.lt6_staff s WHERE s.user_id=lt6_members.user_id AND s.firm_id=lt6_members.firm_id AND s.active=true)
 AND (reserved_access=false OR EXISTS(SELECT 1 FROM public.lt6_staff s WHERE s.user_id=lt6_members.user_id AND s.role IN ('abogado','auxiliar'))));
CREATE POLICY lt6_members_delete ON public.lt6_members FOR DELETE TO authenticated
 USING (firm_id=lt_private.my_firm() AND lt_private.is_owner(case_id) AND user_id<>(select auth.uid()));
CREATE POLICY lt6_deadlines_read ON public.lt6_deadlines FOR SELECT TO authenticated
 USING (firm_id=lt_private.my_firm() AND lt_private.is_member(case_id));
CREATE POLICY lt6_deadlines_insert ON public.lt6_deadlines FOR INSERT TO authenticated
 WITH CHECK (firm_id=lt_private.my_firm() AND lt_private.is_member(case_id) AND created_by=(select auth.uid())
 AND reviewed_at IS NULL AND reviewed_by IS NULL AND completed_at IS NULL);
CREATE POLICY lt6_deadlines_update ON public.lt6_deadlines FOR UPDATE TO authenticated
 USING (firm_id=lt_private.my_firm() AND lt_private.is_member(case_id) AND lt_private.my_role()='abogado')
 WITH CHECK (firm_id=lt_private.my_firm() AND lt_private.is_member(case_id) AND lt_private.my_role()='abogado'
 AND (reviewed_at IS NULL OR reviewed_by=(select auth.uid()))
 AND (completed_at IS NULL OR (completed_by=(select auth.uid()) AND reviewed_at IS NOT NULL)));
CREATE POLICY lt6_documents_read ON public.lt6_documents FOR SELECT TO authenticated
 USING (firm_id=lt_private.my_firm() AND lt_private.can_read_document(case_id,classification));
CREATE POLICY lt6_documents_insert ON public.lt6_documents FOR INSERT TO authenticated
 WITH CHECK (firm_id=lt_private.my_firm() AND created_by=(select auth.uid()) AND lt_private.can_write_document(case_id,classification));

-- Verificación invalidada si cambian las bases del término.
CREATE OR REPLACE FUNCTION lt_private.deadline_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.case_id IS DISTINCT FROM OLD.case_id
    OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
   RAISE EXCEPTION 'No está permitido transferir un término entre expedientes o titulares';
 END IF;
 IF (NEW.due_on, NEW.trigger_on, NEW.notification_method, NEW.rule_reference, NEW.computation_note)
    IS DISTINCT FROM (OLD.due_on, OLD.trigger_on, OLD.notification_method, OLD.rule_reference, OLD.computation_note) THEN
   NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
   NEW.completed_at := NULL; NEW.completed_by := NULL; NEW.completion_note := NULL;
 ELSIF NEW.reviewed_by IS NOT NULL AND (OLD.reviewed_by IS DISTINCT FROM NEW.reviewed_by OR OLD.reviewed_at IS DISTINCT FROM NEW.reviewed_at) THEN
   IF NEW.reviewed_by IS DISTINCT FROM (select auth.uid()) THEN RAISE EXCEPTION 'La revisión debe ser personal'; END IF;
   NEW.reviewed_at := now();
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS lt6_deadline_guard_trigger ON public.lt6_deadlines;
CREATE TRIGGER lt6_deadline_guard_trigger BEFORE UPDATE ON public.lt6_deadlines
 FOR EACH ROW EXECUTE FUNCTION lt_private.deadline_guard();

-- Bucket exclusivo, privado y sin actualización/sobrescritura desde el navegador.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('777-legaltech-v06','777-legaltech-v06',false,5242880,
 ARRAY['application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
 ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='777-legaltech-v06' AND public=true) THEN
  RAISE EXCEPTION 'El bucket 777-legaltech-v06 no es privado';
 END IF;
END $$;
DROP POLICY IF EXISTS lt6_private_read ON storage.objects;
CREATE POLICY lt6_private_read ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='777-legaltech-v06' AND EXISTS(
  SELECT 1 FROM public.lt6_documents d WHERE d.object_path=storage.objects.name
  AND lt_private.can_read_document(d.case_id,d.classification)));
DROP POLICY IF EXISTS lt6_private_insert ON storage.objects;
CREATE POLICY lt6_private_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='777-legaltech-v06' AND EXISTS(
  SELECT 1 FROM public.lt6_documents d WHERE d.object_path=storage.objects.name
  AND d.created_by=(select auth.uid()) AND lt_private.can_write_document(d.case_id,d.classification)));

-- Auditoría de metadatos mínima e interna: no almacena texto ni contenido documental.
CREATE TABLE IF NOT EXISTS lt_private.lt6_audit_events (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 table_name text NOT NULL,
 operation text NOT NULL CHECK (operation IN ('INSERT','UPDATE','DELETE')),
 actor_uid uuid,
 record_key text,
 at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON lt_private.lt6_audit_events FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION lt_private.audit_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE rec jsonb;
BEGIN
 rec:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 INSERT INTO lt_private.lt6_audit_events(table_name,operation,actor_uid,record_key)
 VALUES (TG_TABLE_NAME,TG_OP,auth.uid(),coalesce(rec->>'id',rec->>'case_id'));
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END;
$$;
DO $$ DECLARE target_table text;
BEGIN
 FOREACH target_table IN ARRAY ARRAY['lt6_clients','lt6_cases','lt6_members','lt6_deadlines','lt6_documents'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS lt6_record_audit ON public.%I',target_table);
  EXECUTE format('CREATE TRIGGER lt6_record_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change()',target_table);
 END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION lt_private.audit_change() FROM PUBLIC,anon,authenticated;

-- Helpers no públicos; ejecutables por usuarios autenticados solo para evaluar RLS.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA lt_private FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION lt_private.my_firm(),lt_private.my_role(),lt_private.is_lawyer(uuid),
 lt_private.is_owner(uuid),lt_private.is_member(uuid),lt_private.can_read_document(uuid,text),
 lt_private.can_write_document(uuid,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION lt_private.deadline_guard() FROM PUBLIC,anon,authenticated;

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


-- v0.9: deployment hardening, no other application or schema modified.
DROP POLICY lt6_cases_read ON public.lt6_cases;
CREATE POLICY lt6_cases_read ON public.lt6_cases FOR SELECT TO authenticated
 USING (firm_id=(select lt_private.my_firm()) AND
 (owner_id=(select auth.uid()) OR lt_private.is_member(id)));

-- MFA is restrictive as well as checked by the authorization helpers.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['lt6_firms','lt6_staff','lt6_clients','lt6_cases','lt6_members','lt6_deadlines','lt6_documents','lt7_events'] LOOP
 EXECUTE format('CREATE POLICY lt9_require_mfa ON public.%I AS RESTRICTIVE TO authenticated USING ((select auth.jwt()->>''aal'')=''aal2'' AND coalesce((select auth.jwt()->>''is_anonymous''),''false'')=''false'') WITH CHECK ((select auth.jwt()->>''aal'')=''aal2'' AND coalesce((select auth.jwt()->>''is_anonymous''),''false'')=''false'')',t);
 END LOOP;
END $$;
CREATE POLICY lt9_storage_mfa ON storage.objects AS RESTRICTIVE TO authenticated
 USING (bucket_id <> '777-legaltech-v06' OR (select auth.jwt()->>'aal')='aal2')
 WITH CHECK (bucket_id <> '777-legaltech-v06' OR (select auth.jwt()->>'aal')='aal2');

-- The portal may only review/complete terms; base facts cannot be changed via PATCH.
REVOKE UPDATE ON public.lt6_deadlines FROM authenticated;
GRANT UPDATE(reviewed_by,reviewed_at,completed_by,completed_at,completion_note) ON public.lt6_deadlines TO authenticated;
ALTER TABLE public.lt6_deadlines ADD CONSTRAINT lt9_completion_consistency
 CHECK ((completed_at IS NULL AND completed_by IS NULL AND completion_note IS NULL)
 OR (completed_at IS NOT NULL AND completed_by IS NOT NULL AND reviewed_at IS NOT NULL AND char_length(completion_note)>=5));
CREATE OR REPLACE FUNCTION lt_private.deadline_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF (NEW.id,NEW.firm_id,NEW.case_id,NEW.created_by,NEW.created_at)
 IS DISTINCT FROM (OLD.id,OLD.firm_id,OLD.case_id,OLD.created_by,OLD.created_at) THEN
 RAISE EXCEPTION 'No se permite transferir ni reemplazar un termino'; END IF;
 IF (NEW.due_on,NEW.trigger_on,NEW.notification_method,NEW.rule_reference,NEW.computation_note)
 IS DISTINCT FROM (OLD.due_on,OLD.trigger_on,OLD.notification_method,OLD.rule_reference,OLD.computation_note) THEN
 NEW.reviewed_by:=NULL; NEW.reviewed_at:=NULL;
 NEW.completed_at:=NULL; NEW.completed_by:=NULL; NEW.completion_note:=NULL;
 ELSIF (NEW.reviewed_by,NEW.reviewed_at) IS DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at) THEN
 IF NEW.reviewed_by IS DISTINCT FROM auth.uid() OR NEW.reviewed_at IS NULL THEN
 RAISE EXCEPTION 'La revision debe ser personal'; END IF;
 NEW.reviewed_at:=now();
 END IF;
 IF (NEW.completed_at,NEW.completed_by,NEW.completion_note) IS DISTINCT FROM (OLD.completed_at,OLD.completed_by,OLD.completion_note) THEN
 IF NEW.completed_by IS DISTINCT FROM auth.uid() OR NEW.reviewed_at IS NULL OR NEW.completed_at IS NULL THEN
 RAISE EXCEPTION 'El cumplimiento requiere revision y autor personal'; END IF;
 NEW.completed_at:=now(); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.deadline_guard() FROM PUBLIC,anon,authenticated;
ALTER TABLE public.lt6_documents ADD CONSTRAINT lt9_document_safe_path CHECK
 (object_path ~ ('^' || firm_id::text || '/' || case_id::text || '/' || id::text || '/[a-zA-Z0-9._-]+$') AND object_path NOT LIKE '%..%');
ALTER TABLE lt_private.lt6_audit_events ENABLE ROW LEVEL SECURITY;

-- All foreign keys used in tenant and permission lookups are indexed.
CREATE INDEX lt9_clients_intake ON public.lt6_clients(firm_id,intake_lawyer_id);
CREATE INDEX lt9_clients_creator ON public.lt6_clients(firm_id,created_by);
CREATE INDEX lt9_cases_client ON public.lt6_cases(firm_id,client_id);
CREATE INDEX lt9_cases_owner ON public.lt6_cases(firm_id,owner_id);
CREATE INDEX lt9_members_user ON public.lt6_members(firm_id,user_id);
CREATE INDEX lt9_members_case ON public.lt6_members(firm_id,case_id);
CREATE INDEX lt9_members_assigner ON public.lt6_members(firm_id,assigned_by);
CREATE INDEX lt9_deadlines_case ON public.lt6_deadlines(firm_id,case_id);
CREATE INDEX lt9_deadlines_creator ON public.lt6_deadlines(firm_id,created_by);
CREATE INDEX lt9_deadlines_reviewer ON public.lt6_deadlines(firm_id,reviewed_by);
CREATE INDEX lt9_deadlines_completer ON public.lt6_deadlines(firm_id,completed_by);
CREATE INDEX lt9_documents_case ON public.lt6_documents(firm_id,case_id);
CREATE INDEX lt9_documents_creator ON public.lt6_documents(firm_id,created_by);
CREATE INDEX lt9_events_case ON public.lt7_events(firm_id,case_id);
CREATE INDEX lt9_events_creator ON public.lt7_events(firm_id,created_by);

-- Trust only the staff directory. No privilege is taken from user_metadata.
INSERT INTO public.lt6_firms(id,name) VALUES
 ('77700000-0000-4000-8000-000000000001','777Abogados S.A.S. · Piloto de prueba');
NOTIFY pgrst, 'reload schema';

COMMIT;
