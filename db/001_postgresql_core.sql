-- 777 LEGALTECH · PostgreSQL 15+ · diseño de destino, NO ejecutado en esta entrega.
-- Aplicar en transacción con usuario migrador. La app debe usar una cuenta SIN BYPASSRLS.
BEGIN;
CREATE SCHEMA IF NOT EXISTS legaltech;

CREATE TABLE legaltech.firms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE legaltech.users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 oidc_subject text NOT NULL UNIQUE, email text NOT NULL, full_name text NOT NULL,
 role text NOT NULL CHECK(role IN ('abogado','auxiliar','secretaria')),
 active boolean NOT NULL DEFAULT true, security_admin boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(firm_id,id), UNIQUE(firm_id,email)
);
CREATE TABLE legaltech.clients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 display_name text NOT NULL, privacy_basis text NOT NULL DEFAULT 'pendiente'
 CHECK(privacy_basis IN ('pendiente','autorizacion','otra_base')),
 created_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 code text NOT NULL, client_id uuid NOT NULL REFERENCES legaltech.clients(id),
 title text NOT NULL, specialty text NOT NULL, external_case_number text,
 status text NOT NULL DEFAULT 'activo' CHECK(status IN ('activo','suspendido','cerrado')),
 owner_id uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(firm_id,code), UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,client_id) REFERENCES legaltech.clients(firm_id,id),
 FOREIGN KEY(firm_id,owner_id) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.case_members (
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id), case_id uuid NOT NULL REFERENCES legaltech.cases(id), user_id uuid NOT NULL REFERENCES legaltech.users(id),
 reserved_access boolean NOT NULL DEFAULT false,
 assigned_by uuid NOT NULL REFERENCES legaltech.users(id), assigned_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(case_id,user_id),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,user_id) REFERENCES legaltech.users(firm_id,id),
 FOREIGN KEY(firm_id,assigned_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL REFERENCES legaltech.cases(id), title text NOT NULL,
 classification text NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 created_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.document_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES legaltech.documents(id),
 version_number integer NOT NULL CHECK(version_number > 0),
 original_filename text NOT NULL, storage_key text NOT NULL UNIQUE, mime_type text NOT NULL,
 sha256_hex char(64) NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 size_bytes bigint NOT NULL CHECK(size_bytes > 0), uploaded_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(document_id,version_number)
);
CREATE TABLE legaltech.deadlines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL REFERENCES legaltech.cases(id), title text NOT NULL,
 due_on date NOT NULL, trigger_date date, notification_method text,
 rule_reference text, computation_explanation text, source_document_id uuid REFERENCES legaltech.documents(id),
 created_by uuid NOT NULL REFERENCES legaltech.users(id), reviewed_by uuid REFERENCES legaltech.users(id),
 reviewed_at timestamptz, review_note text, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id),
 CHECK((reviewed_at IS NULL AND reviewed_by IS NULL) OR (reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL))
);
CREATE TABLE legaltech.privacy_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 client_id uuid NOT NULL REFERENCES legaltech.clients(id),
 record_type text NOT NULL CHECK(record_type IN ('autorizacion','consulta','reclamo','supresion','rectificacion','otra_base')),
 basis_or_purpose text NOT NULL, evidence_document_id uuid REFERENCES legaltech.documents(id),
 recorded_by uuid NOT NULL REFERENCES legaltech.users(id), recorded_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,client_id) REFERENCES legaltech.clients(firm_id,id),
 FOREIGN KEY(firm_id,recorded_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 actor_id uuid REFERENCES legaltech.users(id), action text NOT NULL, resource_type text NOT NULL,
 resource_id text, result text NOT NULL CHECK(result IN ('success','denied','error')),
 request_id text, happened_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,actor_id) REFERENCES legaltech.users(firm_id,id)
);
CREATE INDEX idx_cases_client ON legaltech.cases(client_id);
CREATE INDEX idx_case_members_user ON legaltech.case_members(user_id);
CREATE INDEX idx_documents_case ON legaltech.documents(case_id);
CREATE INDEX idx_deadlines_due ON legaltech.deadlines(firm_id,due_on);
CREATE INDEX idx_audit_firm_time ON legaltech.audit_events(firm_id,happened_at DESC);

-- Contexto de autorización establecido por backend fiable al comenzar CADA transacción:
-- BEGIN; SET LOCAL app.firm_id = '<uuid>'; SET LOCAL app.user_id = '<uuid>'; ... COMMIT;
-- No aceptar app.firm_id / app.user_id de entrada HTTP o del cliente.
CREATE FUNCTION legaltech.actor_id() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.user_id',true),'')::uuid $$;
CREATE FUNCTION legaltech.firm_id() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.firm_id',true),'')::uuid $$;
CREATE FUNCTION legaltech.actor_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT u.role FROM legaltech.users u WHERE u.id=legaltech.actor_id() AND u.firm_id=legaltech.firm_id() AND u.active=true LIMIT 1 $$;
CREATE FUNCTION legaltech.is_member(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT EXISTS(SELECT 1 FROM legaltech.case_members m JOIN legaltech.cases c ON c.id=m.case_id
 WHERE m.case_id=p_case AND m.user_id=legaltech.actor_id() AND c.firm_id=legaltech.firm_id()) $$;
CREATE FUNCTION legaltech.is_owner(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT EXISTS(SELECT 1 FROM legaltech.cases c WHERE c.id=p_case AND c.firm_id=legaltech.firm_id()
 AND c.owner_id=legaltech.actor_id() AND legaltech.actor_role()='abogado') $$;
CREATE FUNCTION legaltech.can_read_document(p_case uuid,p_class text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT EXISTS(
  SELECT 1 FROM legaltech.cases c JOIN legaltech.case_members m ON m.case_id=c.id
  JOIN legaltech.users u ON u.id=m.user_id AND u.firm_id=c.firm_id
  WHERE c.id=p_case AND c.firm_id=legaltech.firm_id() AND m.user_id=legaltech.actor_id() AND u.active=true
  AND (u.role='abogado'
       OR (u.role='auxiliar' AND (p_class IN ('administrativo','trabajo') OR (p_class='reservado' AND m.reserved_access)))
       OR (u.role='secretaria' AND p_class='administrativo'))
 ) $$;
CREATE FUNCTION legaltech.can_write_document(p_case uuid,p_class text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT legaltech.is_member(p_case) AND (
  legaltech.actor_role()='abogado'
  OR (legaltech.actor_role()='auxiliar' AND p_class IN ('administrativo','trabajo'))
  OR (legaltech.actor_role()='secretaria' AND p_class='administrativo')) $$;
CREATE FUNCTION legaltech.is_security_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path = pg_catalog, legaltech AS $$
 SELECT EXISTS(SELECT 1 FROM legaltech.users u WHERE u.id=legaltech.actor_id()
 AND u.firm_id=legaltech.firm_id() AND u.security_admin=true AND u.active=true) $$;

ALTER TABLE legaltech.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.case_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.deadlines ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.privacy_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.audit_events ENABLE ROW LEVEL SECURITY;

-- Seguridad en profundidad. Además aplicar comprobaciones en los servicios API.
CREATE POLICY users_read ON legaltech.users FOR SELECT USING (firm_id=legaltech.firm_id() AND active);
CREATE POLICY clients_read ON legaltech.clients FOR SELECT USING (
 firm_id=legaltech.firm_id() AND (created_by=legaltech.actor_id() OR EXISTS(
 SELECT 1 FROM legaltech.cases c WHERE c.client_id=clients.id AND legaltech.is_member(c.id))));
CREATE POLICY clients_insert ON legaltech.clients FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND created_by=legaltech.actor_id() AND legaltech.actor_role() IS NOT NULL);
CREATE POLICY cases_read ON legaltech.cases FOR SELECT USING (
 firm_id=legaltech.firm_id() AND (owner_id=legaltech.actor_id() OR legaltech.is_member(id)));
CREATE POLICY cases_insert ON legaltech.cases FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND owner_id=legaltech.actor_id() AND legaltech.actor_role()='abogado'
 AND EXISTS (SELECT 1 FROM legaltech.clients cl WHERE cl.id=client_id));
CREATE POLICY members_read ON legaltech.case_members FOR SELECT USING (firm_id=legaltech.firm_id() AND (legaltech.is_member(case_id) OR legaltech.is_owner(case_id)));
CREATE POLICY members_insert ON legaltech.case_members FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND legaltech.is_owner(case_id) AND (NOT reserved_access OR EXISTS(
 SELECT 1 FROM legaltech.users u WHERE u.id=user_id AND u.firm_id=legaltech.firm_id() AND u.role IN ('abogado','auxiliar'))));
CREATE POLICY members_update ON legaltech.case_members FOR UPDATE USING (firm_id=legaltech.firm_id() AND legaltech.is_owner(case_id)) WITH CHECK (firm_id=legaltech.firm_id() AND legaltech.is_owner(case_id));
CREATE POLICY documents_read ON legaltech.documents FOR SELECT USING (
 firm_id=legaltech.firm_id() AND legaltech.can_read_document(case_id,classification));
CREATE POLICY documents_insert ON legaltech.documents FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND created_by=legaltech.actor_id() AND legaltech.can_write_document(case_id,classification));
CREATE POLICY versions_read ON legaltech.document_versions FOR SELECT USING (
 EXISTS(SELECT 1 FROM legaltech.documents d WHERE d.id=document_id AND legaltech.can_read_document(d.case_id,d.classification)));
CREATE POLICY versions_insert ON legaltech.document_versions FOR INSERT WITH CHECK (
 uploaded_by=legaltech.actor_id() AND EXISTS(SELECT 1 FROM legaltech.documents d
 WHERE d.id=document_id AND legaltech.can_write_document(d.case_id,d.classification)));
CREATE POLICY deadlines_read ON legaltech.deadlines FOR SELECT USING (
 firm_id=legaltech.firm_id() AND legaltech.is_member(case_id));
CREATE POLICY deadlines_insert ON legaltech.deadlines FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND legaltech.is_member(case_id)
 AND created_by=legaltech.actor_id() AND reviewed_at IS NULL AND reviewed_by IS NULL);
CREATE POLICY deadlines_update ON legaltech.deadlines FOR UPDATE USING (
 firm_id=legaltech.firm_id() AND legaltech.is_member(case_id) AND legaltech.actor_role()='abogado')
 WITH CHECK (firm_id=legaltech.firm_id() AND legaltech.is_member(case_id) AND legaltech.actor_role()='abogado'
 AND (reviewed_by IS NULL OR reviewed_by=legaltech.actor_id()));
CREATE POLICY privacy_read ON legaltech.privacy_records FOR SELECT USING (
 firm_id=legaltech.firm_id() AND EXISTS(SELECT 1 FROM legaltech.clients cl WHERE cl.id=client_id));
CREATE POLICY privacy_insert ON legaltech.privacy_records FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND recorded_by=legaltech.actor_id() AND EXISTS(SELECT 1 FROM legaltech.clients cl WHERE cl.id=client_id));
CREATE POLICY audit_read ON legaltech.audit_events FOR SELECT USING (
 firm_id=legaltech.firm_id() AND legaltech.is_security_admin());
CREATE POLICY audit_insert ON legaltech.audit_events FOR INSERT WITH CHECK (
 firm_id=legaltech.firm_id() AND actor_id=legaltech.actor_id());

CREATE FUNCTION legaltech.deadline_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.due_on IS DISTINCT FROM OLD.due_on OR NEW.trigger_date IS DISTINCT FROM OLD.trigger_date
   OR NEW.notification_method IS DISTINCT FROM OLD.notification_method
   OR NEW.rule_reference IS DISTINCT FROM OLD.rule_reference
   OR NEW.source_document_id IS DISTINCT FROM OLD.source_document_id THEN
   NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.review_note := NULL;
 END IF;
 IF NEW.reviewed_by IS NOT NULL AND (legaltech.actor_role() IS DISTINCT FROM 'abogado'
   OR NEW.reviewed_by IS DISTINCT FROM legaltech.actor_id()
   OR NEW.review_note IS NULL OR length(trim(NEW.review_note)) < 15) THEN
   RAISE EXCEPTION 'La validación exige abogado asignado y nota jurídica suficiente';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER deadline_guard BEFORE UPDATE ON legaltech.deadlines
 FOR EACH ROW EXECUTE FUNCTION legaltech.deadline_review_guard();
CREATE FUNCTION legaltech.reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Registro inmutable'; END $$;
CREATE TRIGGER audit_no_update_delete BEFORE UPDATE OR DELETE ON legaltech.audit_events
 FOR EACH ROW EXECUTE FUNCTION legaltech.reject_audit_mutation();
CREATE TRIGGER versions_no_update_delete BEFORE UPDATE OR DELETE ON legaltech.document_versions
 FOR EACH ROW EXECUTE FUNCTION legaltech.reject_audit_mutation();

-- Se deben otorgar permisos SELECT/INSERT/UPDATE POR TABLA a un rol de BD de mínimos privilegios;
-- NUNCA asignar BYPASSRLS ni privilegios de propietario al rol que usa la aplicación.
COMMIT;
