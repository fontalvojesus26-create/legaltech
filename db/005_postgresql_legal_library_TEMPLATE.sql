-- ESQUEMA OBJETIVO PostgreSQL 15+, NO EJECUTADO: revisar RLS, funciones y privilegios antes de producción.
-- Las fuentes jurídicas son accesibles a la firma (no a clientes); NO se mezclan con anexos reservados.
BEGIN;
CREATE TABLE legaltech.legal_sources (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 kind text NOT NULL CHECK(kind IN ('sentencia','auto','ley','decreto','doctrina','otra')),
 authority text NOT NULL CHECK(authority IN ('corte_constitucional','consejo_estado','corte_suprema','legislacion','procuraduria')),
 title text NOT NULL, identifier text NOT NULL, docket text,
 decision_date date, rapporteur text, chamber text, topics text NOT NULL,
 summary text NOT NULL, official_url text NOT NULL,
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','revisada','observada')),
 review_note text, reviewed_by uuid REFERENCES legaltech.users(id), reviewed_at timestamptz,
 revision integer NOT NULL DEFAULT 1, approved_revision integer,
 created_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id,id),
 CHECK(status!='revisada' OR (approved_revision=revision AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES legaltech.users(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.legal_passages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 source_id uuid NOT NULL REFERENCES legaltech.legal_sources(id),
 locator text NOT NULL, exact_text text NOT NULL, analysis_note text,
 created_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,source_id) REFERENCES legaltech.legal_sources(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.case_legal_references (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL REFERENCES legaltech.cases(id),
 passage_id uuid NOT NULL REFERENCES legaltech.legal_passages(id),
 relevance_note text NOT NULL,
 created_by uuid NOT NULL REFERENCES legaltech.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,passage_id),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,passage_id) REFERENCES legaltech.legal_passages(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE INDEX idx_legal_source_lookup ON legaltech.legal_sources(firm_id,authority,status,decision_date);
CREATE INDEX idx_legal_sources_search ON legaltech.legal_sources
 USING GIN (to_tsvector('spanish', coalesce(title,'')||' '||coalesce(identifier,'')||' '||coalesce(docket,'')||' '||coalesce(topics,'')||' '||coalesce(summary,'')));
CREATE INDEX idx_legal_passage_search ON legaltech.legal_passages USING GIN (to_tsvector('spanish',exact_text));
CREATE INDEX idx_case_legal_ref_case ON legaltech.case_legal_references(firm_id,case_id);

-- POLÍTICAS DE LECTURA INICIALES · no sustituyen controles de capa API.
-- Para escritura es necesario definir políticas separadas por comando y validaciones de negocio
-- (abogado, invalidación de revisión, auditoría y gestión de versiones en transacción).
ALTER TABLE legaltech.legal_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.legal_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.case_legal_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.legal_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE legaltech.legal_passages FORCE ROW LEVEL SECURITY;
ALTER TABLE legaltech.case_legal_references FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_sources_select ON legaltech.legal_sources FOR SELECT USING
 (firm_id=legaltech.firm_id() AND (legaltech.actor_role()!='secretaria' OR status='revisada'));
CREATE POLICY legal_passages_select ON legaltech.legal_passages FOR SELECT USING
 (firm_id=legaltech.firm_id() AND EXISTS (
   SELECT 1 FROM legaltech.legal_sources s WHERE s.id=source_id AND s.firm_id=legaltech.firm_id()
 ));
CREATE POLICY case_legal_references_select ON legaltech.case_legal_references FOR SELECT USING
 (firm_id=legaltech.firm_id() AND legaltech.actor_role() IN ('abogado','auxiliar') AND EXISTS (
  SELECT 1 FROM legaltech.case_members m WHERE m.case_id=case_legal_references.case_id AND m.user_id=legaltech.actor_id()
 ));
-- Sin permisos INSERT/UPDATE/DELETE para la cuenta de aplicación hasta implementar y aprobar políticas RLS.
COMMIT;
