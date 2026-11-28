-- v0.4: laboratorio local de análisis documental. Ningún dato de producción.
CREATE TABLE document_extractions (
 document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE RESTRICT,
 case_id TEXT NOT NULL REFERENCES cases(id),
 text_body TEXT NOT NULL,
 extraction_method TEXT NOT NULL,
 truncated INTEGER NOT NULL DEFAULT 0 CHECK(truncated IN (0,1)),
 file_sha256 TEXT NOT NULL,
 extracted_by TEXT NOT NULL REFERENCES users(id),
 extracted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_extractions_case ON document_extractions(case_id);
CREATE TABLE analysis_facts (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES cases(id),
 document_id TEXT NOT NULL REFERENCES documents(id),
 issue_key TEXT NOT NULL,
 locator TEXT NOT NULL,
 proposition TEXT NOT NULL,
 exact_quote TEXT NOT NULL,
 stance TEXT NOT NULL CHECK(stance IN ('respalda','contradice','contexto')),
 classification TEXT NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 observation TEXT,
 quote_hash TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_by TEXT REFERENCES users(id),
 review_note TEXT,
 reviewed_at TEXT
);
CREATE INDEX idx_analysis_facts_case ON analysis_facts(case_id,issue_key);
CREATE TABLE analysis_drafts (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES cases(id),
 template TEXT NOT NULL CHECK(template IN ('descargos','peticion','alegatos','general')),
 title TEXT NOT NULL,
 content TEXT NOT NULL,
 classification TEXT NOT NULL CHECK(classification IN ('administrativo','trabajo','reservado','secreto_profesional')),
 status TEXT NOT NULL DEFAULT 'borrador' CHECK(status IN ('borrador','aprobado')),
 version INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 edited_at TEXT,
 approved_by TEXT REFERENCES users(id),
 approval_note TEXT,
 approved_at TEXT
);
CREATE TABLE draft_evidence_snapshots (
 draft_id TEXT NOT NULL REFERENCES analysis_drafts(id),
 evidence_kind TEXT NOT NULL CHECK(evidence_kind IN ('fact','legal_passage')),
 evidence_id TEXT NOT NULL,
 source_revision INTEGER NOT NULL,
 PRIMARY KEY(draft_id,evidence_kind,evidence_id)
);
CREATE INDEX idx_drafts_case ON analysis_drafts(case_id,created_at);
