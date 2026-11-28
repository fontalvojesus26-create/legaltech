BEGIN;
CREATE TABLE public.lt11_import_batches(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 source_name text NOT NULL,source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
 source_rows integer NOT NULL CHECK(source_rows>=0),matter_count integer NOT NULL CHECK(matter_count>=0),
 summary jsonb NOT NULL DEFAULT '{}',created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(firm_id,id),UNIQUE(firm_id,source_sha256),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE TABLE public.lt11_case_registry(
 case_id uuid PRIMARY KEY,firm_id uuid NOT NULL,batch_id uuid NOT NULL,source_key text NOT NULL,
 claimant_label text NOT NULL,control_label text NOT NULL,court text NOT NULL DEFAULT '',city text NOT NULL DEFAULT '',
 docket_raw text NOT NULL DEFAULT '',dockets text[] NOT NULL DEFAULT '{}',
 judgment_indicated boolean NOT NULL DEFAULT false,
 retrieval_status text NOT NULL CHECK(retrieval_status IN ('por_buscar','con_sentencia','por_verificar','sin_radicado_completo','acceso_limitado','sin_archivo_publico','sin_sentencia_localizada','reservado_origen','busqueda_parcial')),
 retrieval_note text NOT NULL DEFAULT '',checked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 search_vector tsvector GENERATED ALWAYS AS(to_tsvector('spanish'::regconfig,claimant_label||' '||control_label||' '||court||' '||city||' '||docket_raw)) STORED,
 UNIQUE(firm_id,case_id),UNIQUE(firm_id,source_key),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,batch_id) REFERENCES public.lt11_import_batches(firm_id,id)
);
CREATE TABLE public.lt11_source_rows(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL,batch_id uuid NOT NULL,case_id uuid NOT NULL,
 sheet_name text NOT NULL,row_number integer NOT NULL CHECK(row_number>0),original_cells jsonb NOT NULL,
 UNIQUE(batch_id,sheet_name,row_number),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,batch_id) REFERENCES public.lt11_import_batches(firm_id,id)
);
CREATE TABLE public.lt11_judgments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL,case_id uuid NOT NULL,batch_id uuid NOT NULL,
 title text NOT NULL,document_kind text NOT NULL CHECK(document_kind IN ('sentencia','auto','notificacion','candidato')),
 match_status text NOT NULL CHECK(match_status IN ('radicado_coincide','pendiente_cotejo')),
 review_status text NOT NULL DEFAULT 'pendiente_revision' CHECK(review_status IN ('pendiente_revision','revisada','observada')),
 source_url text NOT NULL CHECK(source_url ~ '^https://([a-z0-9-]+\.)*(ramajudicial|consejodeestado)\.gov\.co(:448)?/'),
 source_docket text NOT NULL,source_document_id text NOT NULL,source_court text NOT NULL,
 bucket_id text NOT NULL DEFAULT '777-legaltech-sentencias' CHECK(bucket_id='777-legaltech-sentencias'),
 object_path text NOT NULL UNIQUE,sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 26214400),page_count integer NOT NULL CHECK(page_count>0),
 content_text text NOT NULL DEFAULT '',evidence jsonb NOT NULL DEFAULT '{}',
 storage_status text NOT NULL DEFAULT 'pendiente_carga' CHECK(storage_status IN ('pendiente_carga','disponible','error_carga')),
 downloaded_at timestamptz NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 search_vector tsvector GENERATED ALWAYS AS(to_tsvector('spanish'::regconfig,title||' '||source_docket||' '||content_text)) STORED,
 UNIQUE(firm_id,case_id,sha256),UNIQUE(firm_id,case_id,source_document_id),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,batch_id) REFERENCES public.lt11_import_batches(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 CHECK(object_path ~ ('^'||firm_id::text||'/'||case_id::text||'/'||id::text||'/[a-zA-Z0-9_-]+\.pdf$'))
);
CREATE INDEX lt11_batch_creator ON public.lt11_import_batches(firm_id,created_by);
CREATE INDEX lt11_registry_case ON public.lt11_case_registry(firm_id,case_id);
CREATE INDEX lt11_registry_batch ON public.lt11_case_registry(firm_id,batch_id);
CREATE INDEX lt11_registry_fts ON public.lt11_case_registry USING gin(search_vector);
CREATE INDEX lt11_rows_case ON public.lt11_source_rows(firm_id,case_id);
CREATE INDEX lt11_rows_batch ON public.lt11_source_rows(firm_id,batch_id);
CREATE INDEX lt11_judgments_case ON public.lt11_judgments(firm_id,case_id);
CREATE INDEX lt11_judgments_batch ON public.lt11_judgments(firm_id,batch_id);
CREATE INDEX lt11_judgments_creator ON public.lt11_judgments(firm_id,created_by);
CREATE INDEX lt11_judgments_fts ON public.lt11_judgments USING gin(search_vector);

ALTER TABLE public.lt11_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt11_case_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt11_source_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lt11_judgments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt11_import_batches,public.lt11_case_registry,public.lt11_source_rows,public.lt11_judgments FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.lt11_import_batches,public.lt11_case_registry,public.lt11_source_rows,public.lt11_judgments TO authenticated;
CREATE POLICY lt11_batch_read ON public.lt11_import_batches FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado');
CREATE POLICY lt11_registry_read ON public.lt11_case_registry FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.is_member(case_id));
CREATE POLICY lt11_rows_read ON public.lt11_source_rows FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.can_read_document(case_id,'reservado'));
CREATE POLICY lt11_judgments_read ON public.lt11_judgments FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.can_read_document(case_id,'reservado'));
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['lt11_import_batches','lt11_case_registry','lt11_source_rows','lt11_judgments'] LOOP
 EXECUTE format('CREATE POLICY lt11_require_mfa ON public.%I AS RESTRICTIVE TO authenticated USING ((select (auth.jwt()->>''aal'')=''aal2'' AND coalesce(auth.jwt()->>''is_anonymous'',''false'')=''false'')) WITH CHECK (false)',t);
 END LOOP;
END $$;
CREATE TRIGGER lt11_registry_audit AFTER INSERT OR UPDATE ON public.lt11_case_registry FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
CREATE TRIGGER lt11_judgment_audit AFTER INSERT OR UPDATE ON public.lt11_judgments FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('777-legaltech-sentencias','777-legaltech-sentencias',false,26214400,ARRAY['application/pdf']);
CREATE POLICY lt11_files_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='777-legaltech-sentencias' AND EXISTS(SELECT 1 FROM public.lt11_judgments j WHERE j.object_path=storage.objects.name AND j.storage_status='disponible' AND lt_private.can_read_document(j.case_id,'reservado')));
-- No public/client upload policy. The bounded import service validates manifest,
-- original bytes and checksum before writing, and is disabled after this batch.
CREATE POLICY lt11_files_mfa ON storage.objects AS RESTRICTIVE TO authenticated
 USING(bucket_id<>'777-legaltech-sentencias' OR (select auth.jwt()->>'aal')='aal2')
 WITH CHECK(bucket_id<>'777-legaltech-sentencias');

CREATE FUNCTION public.lt11_import_summary() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('visible_cases',(SELECT count(*) FROM public.lt11_case_registry),
 'with_full_docket',(SELECT count(*) FROM public.lt11_case_registry WHERE cardinality(dockets)>0),
 'judgments',(SELECT count(*) FROM public.lt11_judgments WHERE document_kind='sentencia' AND match_status='radicado_coincide' AND storage_status='disponible'),
 'documents',(SELECT count(*) FROM public.lt11_judgments WHERE storage_status='disponible'),
 'pending',(SELECT count(*) FROM public.lt11_case_registry WHERE retrieval_status<>'con_sentencia'))
$$;
REVOKE ALL ON FUNCTION public.lt11_import_summary() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt11_import_summary() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
