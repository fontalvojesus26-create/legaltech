-- v0.4 ESQUEMA DE DISEÑO PostgreSQL 15+; NO EJECUTAR DIRECTAMENTE EN PRODUCCIÓN.
-- Requiere migraciones 001-005, autorización RLS por operación, pruebas y privilegios mínimos.
BEGIN;
CREATE TABLE legaltech.document_extractions (
 document_id uuid PRIMARY KEY,
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL,
 text_body text NOT NULL,
 extraction_method text NOT NULL,
 truncated boolean NOT NULL DEFAULT false,
 file_sha256 text NOT NULL,
 extracted_by uuid NOT NULL,
 extracted_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(firm_id,document_id) REFERENCES legaltech.documents(firm_id,id),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,extracted_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.analysis_facts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL,
 document_id uuid NOT NULL,
 issue_key text NOT NULL,
 locator text NOT NULL,
 proposition text NOT NULL,
 exact_quote text NOT NULL,
 stance text NOT NULL CHECK(stance IN ('respalda','contradice','contexto')),
 classification text NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 observation text,
 quote_hash text NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid,
 review_note text,
 reviewed_at timestamptz,
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,document_id) REFERENCES legaltech.documents(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.analysis_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 case_id uuid NOT NULL,
 template text NOT NULL CHECK(template IN ('descargos','peticion','alegatos','general')),
 title text NOT NULL,
 content text NOT NULL,
 classification text NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 status text NOT NULL DEFAULT 'borrador' CHECK(status IN ('borrador','aprobado')),
 version integer NOT NULL DEFAULT 1,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 edited_at timestamptz,
 approved_by uuid,
 approval_note text,
 approved_at timestamptz,
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,case_id) REFERENCES legaltech.cases(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES legaltech.users(firm_id,id),
 FOREIGN KEY(firm_id,approved_by) REFERENCES legaltech.users(firm_id,id)
);
CREATE TABLE legaltech.draft_evidence_snapshots (
 firm_id uuid NOT NULL REFERENCES legaltech.firms(id),
 draft_id uuid NOT NULL,
 evidence_kind text NOT NULL CHECK(evidence_kind IN ('fact','legal_passage')),
 evidence_id uuid NOT NULL,
 source_revision integer NOT NULL,
 PRIMARY KEY(draft_id,evidence_kind,evidence_id),
 FOREIGN KEY(firm_id,draft_id) REFERENCES legaltech.analysis_drafts(firm_id,id)
);
CREATE INDEX idx_fact_issue ON legaltech.analysis_facts(firm_id,case_id,issue_key);
CREATE INDEX idx_draft_case ON legaltech.analysis_drafts(firm_id,case_id,created_at);
CREATE INDEX idx_extraction_case ON legaltech.document_extractions(firm_id,case_id);
ALTER TABLE legaltech.document_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.analysis_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.analysis_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.draft_evidence_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE legaltech.document_extractions FORCE ROW LEVEL SECURITY;
ALTER TABLE legaltech.analysis_facts FORCE ROW LEVEL SECURITY;
ALTER TABLE legaltech.analysis_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE legaltech.draft_evidence_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY extraction_read ON legaltech.document_extractions FOR SELECT USING(
 firm_id=legaltech.firm_id() AND legaltech.actor_role() IN ('abogado','auxiliar') AND EXISTS(
 SELECT 1 FROM legaltech.documents d WHERE d.id=document_id AND d.firm_id=firm_id
 AND legaltech.can_read_document(d.case_id,d.classification)));
CREATE POLICY facts_read ON legaltech.analysis_facts FOR SELECT USING(
 firm_id=legaltech.firm_id() AND legaltech.actor_role() IN ('abogado','auxiliar')
 AND legaltech.can_read_document(case_id,classification));
CREATE POLICY drafts_read ON legaltech.analysis_drafts FOR SELECT USING(
 firm_id=legaltech.firm_id() AND legaltech.actor_role() IN ('abogado','auxiliar')
 AND legaltech.can_read_document(case_id,classification));
CREATE POLICY snapshots_read ON legaltech.draft_evidence_snapshots FOR SELECT USING(
 firm_id=legaltech.firm_id() AND EXISTS(
 SELECT 1 FROM legaltech.analysis_drafts d WHERE d.id=draft_id AND d.firm_id=legaltech.firm_id()));
-- INTENCIONALMENTE SIN POLÍTICAS DE ESCRITURA: requieren guards transaccionales,
-- controles de revisión, versionado, hash, membresía, auditoría y pruebas por rol.
-- No conceder permisos de tabla al rol de runtime hasta autorizar políticas.
COMMIT;
