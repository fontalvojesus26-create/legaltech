-- 777 LEGALTECH v0.3 · Biblioteca jurídica manual. Sin ingesta automática ni IA.
CREATE TABLE legal_sources (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('sentencia','auto','ley','decreto','doctrina','otra')),
 authority TEXT NOT NULL CHECK(authority IN ('corte_constitucional','consejo_estado','corte_suprema','legislacion','procuraduria')),
 title TEXT NOT NULL,
 identifier TEXT NOT NULL,
 docket TEXT,
 decision_date TEXT,
 rapporteur TEXT,
 chamber TEXT,
 topics TEXT NOT NULL,
 summary TEXT NOT NULL,
 official_url TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','revisada','observada')),
 review_note TEXT,
 reviewed_by TEXT REFERENCES users(id),
 reviewed_at TEXT,
 revision INTEGER NOT NULL DEFAULT 1,
 approved_revision INTEGER,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(status != 'revisada' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND approved_revision=revision))
);
CREATE TABLE legal_passages (
 id TEXT PRIMARY KEY,
 source_id TEXT NOT NULL REFERENCES legal_sources(id) ON DELETE RESTRICT,
 locator TEXT NOT NULL,
 exact_text TEXT NOT NULL,
 analysis_note TEXT,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE case_legal_references (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
 passage_id TEXT NOT NULL REFERENCES legal_passages(id) ON DELETE RESTRICT,
 relevance_note TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(case_id,passage_id)
);
CREATE VIRTUAL TABLE legal_sources_fts USING fts5(
 source_id UNINDEXED, title, identifier, docket, authority, topics, summary, passages,
 tokenize='unicode61 remove_diacritics 2'
);
CREATE INDEX idx_legal_sources_authority ON legal_sources(authority,status,decision_date);
CREATE INDEX idx_legal_sources_identifier ON legal_sources(identifier);
CREATE INDEX idx_legal_passages_source ON legal_passages(source_id);
CREATE INDEX idx_case_legal_references_case ON case_legal_references(case_id);
