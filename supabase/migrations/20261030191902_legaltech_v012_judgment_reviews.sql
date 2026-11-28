BEGIN;
CREATE TABLE public.lt12_judgment_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL,case_id uuid NOT NULL,judgment_id uuid NOT NULL REFERENCES public.lt11_judgments(id),
 previous_id uuid REFERENCES public.lt12_judgment_reviews(id),
 expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[a-f0-9]{64}$'),
 state text NOT NULL CHECK(state IN ('cotejada','observada')),
 locator text NOT NULL CHECK(char_length(btrim(locator)) BETWEEN 2 AND 250),
 note text NOT NULL CHECK(char_length(btrim(note)) BETWEEN 10 AND 4000),
 reviewed_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt12_reviews_document ON public.lt12_judgment_reviews(judgment_id,created_at DESC,id DESC);
CREATE INDEX lt12_reviews_case ON public.lt12_judgment_reviews(firm_id,case_id);
CREATE INDEX lt12_reviews_actor ON public.lt12_judgment_reviews(firm_id,reviewed_by);
CREATE INDEX lt12_reviews_previous ON public.lt12_judgment_reviews(previous_id);
ALTER TABLE public.lt12_judgment_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt12_judgment_reviews FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt12_judgment_reviews TO authenticated;
CREATE POLICY lt12_read ON public.lt12_judgment_reviews FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.can_read_document(case_id,'reservado'));
CREATE POLICY lt12_append ON public.lt12_judgment_reviews FOR INSERT TO authenticated
 WITH CHECK(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado' AND reviewed_by=(select auth.uid()) AND lt_private.can_read_document(case_id,'reservado'));
CREATE POLICY lt12_mfa ON public.lt12_judgment_reviews AS RESTRICTIVE TO authenticated
 USING((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false')
 WITH CHECK((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false');
CREATE FUNCTION lt_private.prepare_judgment_review() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE d public.lt11_judgments; last_id uuid;
BEGIN
 IF auth.uid() IS NULL OR lt_private.my_role() IS DISTINCT FROM 'abogado' OR (auth.jwt()->>'aal') IS DISTINCT FROM 'aal2' OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' THEN
  RAISE EXCEPTION 'Solo un abogado con segundo factor puede registrar un cotejo' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.lt11_judgments WHERE id=NEW.judgment_id;
 IF d.id IS NULL OR NOT lt_private.can_read_document(d.case_id,'reservado') THEN RAISE EXCEPTION 'Documento no accesible' USING ERRCODE='42501';END IF;
 IF d.storage_status<>'disponible' OR d.document_kind<>'sentencia' OR d.match_status<>'radicado_coincide' OR d.sha256<>NEW.expected_sha256 THEN
  RAISE EXCEPTION 'Se requiere una sentencia disponible con radicado y huella coincidentes' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.judgment_id::text,12));
 SELECT id INTO last_id FROM public.lt12_judgment_reviews WHERE judgment_id=NEW.judgment_id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF last_id IS DISTINCT FROM NEW.previous_id THEN RAISE EXCEPTION 'La revisión cambió; actualice el expediente antes de guardar' USING ERRCODE='40001';END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=d.firm_id;NEW.case_id=d.case_id;NEW.reviewed_by=auth.uid();NEW.created_at=clock_timestamp();
 NEW.note=btrim(NEW.note);NEW.locator=btrim(NEW.locator);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_judgment_review() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt12_prepare BEFORE INSERT ON public.lt12_judgment_reviews FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_judgment_review();
CREATE TRIGGER lt12_audit AFTER INSERT ON public.lt12_judgment_reviews FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
NOTIFY pgrst,'reload schema';
COMMIT;
