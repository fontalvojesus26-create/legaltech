BEGIN;
CREATE TABLE public.lt16_document_versions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL DEFAULT gen_random_uuid(),revision integer NOT NULL DEFAULT 1,previous_id uuid REFERENCES public.lt16_document_versions(id),
 firm_id uuid NOT NULL,case_id uuid NOT NULL,classification text NOT NULL CHECK(classification IN('administrativo','trabajo','reservado','secreto_profesional')),
 title text NOT NULL CHECK(char_length(btrim(title))BETWEEN 3 AND 250),origin_note text NOT NULL CHECK(char_length(btrim(origin_note))BETWEEN 5 AND 2000),
 file_id uuid REFERENCES public.lt6_documents(id),judgment_id uuid REFERENCES public.lt11_judgments(id),
 sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(file_id,judgment_id)=1),UNIQUE(group_id,revision),
 FOREIGN KEY(firm_id,case_id)REFERENCES public.lt6_cases(firm_id,id),FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt16_versions_case ON public.lt16_document_versions(firm_id,case_id);
CREATE INDEX lt16_versions_creator ON public.lt16_document_versions(firm_id,created_by);
CREATE INDEX lt16_versions_file ON public.lt16_document_versions(file_id);
CREATE INDEX lt16_versions_judgment ON public.lt16_document_versions(judgment_id);
CREATE INDEX lt16_versions_previous ON public.lt16_document_versions(previous_id);
CREATE TABLE public.lt16_document_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL DEFAULT gen_random_uuid(),revision integer NOT NULL DEFAULT 1,previous_id uuid REFERENCES public.lt16_document_requests(id),
 firm_id uuid NOT NULL,case_id uuid NOT NULL,classification text NOT NULL CHECK(classification IN('administrativo','trabajo','reservado','secreto_profesional')),
 title text NOT NULL CHECK(char_length(btrim(title))BETWEEN 3 AND 250),state text NOT NULL DEFAULT 'pendiente' CHECK(state IN('pendiente','recibido','no_disponible')),
 version_id uuid REFERENCES public.lt16_document_versions(id),note text NOT NULL CHECK(char_length(btrim(note))BETWEEN 5 AND 2000),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(request_id,revision),
 CHECK((state='recibido')=(version_id IS NOT NULL)),
 FOREIGN KEY(firm_id,case_id)REFERENCES public.lt6_cases(firm_id,id),FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt16_requests_case ON public.lt16_document_requests(firm_id,case_id);
CREATE INDEX lt16_requests_creator ON public.lt16_document_requests(firm_id,created_by);
CREATE INDEX lt16_requests_previous ON public.lt16_document_requests(previous_id);
CREATE INDEX lt16_requests_version ON public.lt16_document_requests(version_id);
CREATE TABLE public.lt16_text_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL,case_id uuid NOT NULL,version_id uuid NOT NULL REFERENCES public.lt16_document_versions(id),
 classification text NOT NULL,sha256 text NOT NULL,method text NOT NULL CHECK(method IN('texto_pdf','ocr_local','mixto','texto_plano')),
 first_page integer NOT NULL CHECK(first_page>0),last_page integer NOT NULL,total_pages integer NOT NULL,
 content_text text NOT NULL CHECK(char_length(content_text) BETWEEN 1 AND 500000),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(last_page>=first_page AND last_page<=total_pages AND last_page-first_page<10),
 FOREIGN KEY(firm_id,case_id)REFERENCES public.lt6_cases(firm_id,id),FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt16_text_case ON public.lt16_text_runs(firm_id,case_id);
CREATE INDEX lt16_text_version ON public.lt16_text_runs(version_id,created_at);
CREATE INDEX lt16_text_creator ON public.lt16_text_runs(firm_id,created_by);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['lt16_document_versions','lt16_document_requests','lt16_text_runs']LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
 EXECUTE format('GRANT SELECT,INSERT ON public.%I TO authenticated',t);
 EXECUTE format('CREATE POLICY lt16_read ON public.%I FOR SELECT TO authenticated USING(firm_id=(select lt_private.my_firm())AND lt_private.can_read_document(case_id,classification))',t);
 EXECUTE format('CREATE POLICY lt16_write ON public.%I FOR INSERT TO authenticated WITH CHECK(firm_id=(select lt_private.my_firm())AND created_by=(select auth.uid())AND lt_private.can_write_document(case_id,classification))',t);
 EXECUTE format('CREATE POLICY lt16_mfa ON public.%I AS RESTRICTIVE TO authenticated USING((select auth.jwt()->>''aal'')=''aal2'' AND(select coalesce(auth.jwt()->>''is_anonymous'',''false''))=''false'')WITH CHECK((select auth.jwt()->>''aal'')=''aal2'' AND(select coalesce(auth.jwt()->>''is_anonymous'',''false''))=''false'')',t);
 EXECUTE format('CREATE TRIGGER lt16_audit AFTER INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change()',t);
END LOOP;END $$;
CREATE FUNCTION lt_private.prepare_document_version()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt16_document_versions;f public.lt6_documents;j public.lt11_judgments;bucket text;object text;
BEGIN
 IF NOT lt_private.can_write_document(NEW.case_id,NEW.classification) OR (auth.jwt()->>'aal')IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'Documento no autorizado' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.group_id::text,16));
 SELECT * INTO old FROM public.lt16_document_versions WHERE group_id=NEW.group_id ORDER BY revision DESC LIMIT 1;
 IF old.id IS NOT NULL THEN
  IF NEW.previous_id IS DISTINCT FROM old.id THEN RAISE EXCEPTION 'La versión cambió; actualice antes de guardar' USING ERRCODE='40001';END IF;
  IF NEW.case_id<>old.case_id OR NEW.classification<>old.classification THEN RAISE EXCEPTION 'Expediente y reserva de la serie son inmutables' USING ERRCODE='23514';END IF;
  NEW.revision=old.revision+1;
 ELSE IF NEW.previous_id IS NOT NULL THEN RAISE EXCEPTION 'Serie no disponible' USING ERRCODE='23514';END IF;NEW.revision=1;END IF;
 IF num_nonnulls(NEW.file_id,NEW.judgment_id)<>1 THEN RAISE EXCEPTION 'Seleccione un único archivo' USING ERRCODE='23514';END IF;
 IF NEW.file_id IS NOT NULL THEN
  SELECT * INTO f FROM public.lt6_documents WHERE id=NEW.file_id;
  IF f.id IS NULL OR f.case_id<>NEW.case_id OR f.classification<>NEW.classification THEN RAISE EXCEPTION 'Archivo ajeno al expediente o a la reserva' USING ERRCODE='23514';END IF;
  NEW.firm_id=f.firm_id;NEW.sha256=f.sha256;bucket='777-legaltech-v06';object=f.object_path;
 ELSE
  SELECT * INTO j FROM public.lt11_judgments WHERE id=NEW.judgment_id;
  IF j.id IS NULL OR j.case_id<>NEW.case_id OR NEW.classification<>'reservado' OR j.storage_status<>'disponible' THEN RAISE EXCEPTION 'Documento importado no disponible para este expediente' USING ERRCODE='23514';END IF;
  NEW.firm_id=j.firm_id;NEW.sha256=j.sha256;bucket=j.bucket_id;object=j.object_path;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id=bucket AND name=object)THEN RAISE EXCEPTION 'Carga incompleta: falta el objeto en el almacenamiento privado' USING ERRCODE='23514';END IF;
 NEW.id=gen_random_uuid();NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();RETURN NEW;
END $$;
CREATE FUNCTION lt_private.prepare_document_request()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt16_document_requests;v public.lt16_document_versions;
BEGIN
 IF NOT lt_private.can_write_document(NEW.case_id,NEW.classification)OR(auth.jwt()->>'aal')IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'Faltante no autorizado' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.request_id::text,160));
 SELECT * INTO old FROM public.lt16_document_requests WHERE request_id=NEW.request_id ORDER BY revision DESC LIMIT 1;
 IF old.id IS NOT NULL THEN
  IF NEW.previous_id IS DISTINCT FROM old.id THEN RAISE EXCEPTION 'El faltante cambió; actualice antes de guardar' USING ERRCODE='40001';END IF;
  IF NEW.case_id<>old.case_id OR NEW.classification<>old.classification THEN RAISE EXCEPTION 'Expediente y reserva son inmutables' USING ERRCODE='23514';END IF;NEW.revision=old.revision+1;
 ELSE IF NEW.previous_id IS NOT NULL OR NEW.state<>'pendiente' THEN RAISE EXCEPTION 'El faltante debe iniciar pendiente' USING ERRCODE='23514';END IF;NEW.revision=1;END IF;
 IF NEW.state='no_disponible'AND lt_private.my_role()<>'abogado' THEN RAISE EXCEPTION 'Solo un abogado puede dejar constancia de no disponibilidad' USING ERRCODE='42501';END IF;
 IF NEW.version_id IS NOT NULL THEN
  SELECT * INTO v FROM public.lt16_document_versions WHERE id=NEW.version_id;
  IF v.id IS NULL OR v.case_id<>NEW.case_id OR v.classification<>NEW.classification THEN RAISE EXCEPTION 'La recepción requiere una versión del mismo expediente y reserva' USING ERRCODE='23514';END IF;
 END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=lt_private.my_firm();NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();RETURN NEW;
END $$;
CREATE FUNCTION lt_private.prepare_document_text()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v public.lt16_document_versions;
BEGIN
 SELECT * INTO v FROM public.lt16_document_versions WHERE id=NEW.version_id;
 IF v.id IS NULL OR NOT lt_private.can_write_document(v.case_id,v.classification)OR(auth.jwt()->>'aal')IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'Texto no autorizado' USING ERRCODE='42501';END IF;
 IF NEW.sha256 IS DISTINCT FROM v.sha256 THEN RAISE EXCEPTION 'La huella del texto no corresponde a la versión' USING ERRCODE='23514';END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=v.firm_id;NEW.case_id=v.case_id;NEW.classification=v.classification;NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_document_version(),lt_private.prepare_document_request(),lt_private.prepare_document_text() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt16_prepare BEFORE INSERT ON public.lt16_document_versions FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_document_version();
CREATE TRIGGER lt16_prepare BEFORE INSERT ON public.lt16_document_requests FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_document_request();
CREATE TRIGGER lt16_prepare BEFORE INSERT ON public.lt16_text_runs FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_document_text();
NOTIFY pgrst,'reload schema';
COMMIT;
