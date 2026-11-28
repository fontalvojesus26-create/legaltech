BEGIN;
CREATE TABLE public.lt13_decision_sheets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL,case_id uuid NOT NULL,judgment_id uuid NOT NULL REFERENCES public.lt11_judgments(id),
 previous_id uuid REFERENCES public.lt13_decision_sheets(id),
 expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[a-f0-9]{64}$'),
 review_id uuid NOT NULL REFERENCES public.lt12_judgment_reviews(id),
 court text NOT NULL CHECK(char_length(btrim(court)) BETWEEN 2 AND 300),
 decision_date date NOT NULL,
 instance text NOT NULL CHECK(instance IN ('primera','segunda','unica','otra')),
 outcome text NOT NULL CHECK(char_length(btrim(outcome)) BETWEEN 3 AND 1000),
 ruling text NOT NULL CHECK(char_length(btrim(ruling)) BETWEEN 20 AND 12000),
 locator text NOT NULL CHECK(char_length(btrim(locator)) BETWEEN 2 AND 250),
 note text NOT NULL CHECK(char_length(btrim(note)) BETWEEN 10 AND 4000),
 reviewed_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt13_reviews_document ON public.lt13_decision_sheets(judgment_id,created_at DESC,id DESC);
CREATE INDEX lt13_reviews_case ON public.lt13_decision_sheets(firm_id,case_id);
CREATE INDEX lt13_reviews_actor ON public.lt13_decision_sheets(firm_id,reviewed_by);
CREATE INDEX lt13_reviews_previous ON public.lt13_decision_sheets(previous_id);
ALTER TABLE public.lt13_decision_sheets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt13_decision_sheets FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt13_decision_sheets TO authenticated;
CREATE POLICY lt13_read ON public.lt13_decision_sheets FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.can_read_document(case_id,'reservado'));
CREATE POLICY lt13_append ON public.lt13_decision_sheets FOR INSERT TO authenticated
 WITH CHECK(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado' AND reviewed_by=(select auth.uid()) AND lt_private.can_read_document(case_id,'reservado'));
CREATE POLICY lt13_mfa ON public.lt13_decision_sheets AS RESTRICTIVE TO authenticated
 USING((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false')
 WITH CHECK((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false');
CREATE FUNCTION lt_private.prepare_decision_sheet() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE d public.lt11_judgments; last_id uuid; review public.lt12_judgment_reviews;
BEGIN
 IF auth.uid() IS NULL OR lt_private.my_role() IS DISTINCT FROM 'abogado' OR (auth.jwt()->>'aal') IS DISTINCT FROM 'aal2' OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' THEN
  RAISE EXCEPTION 'Solo un abogado con segundo factor puede registrar una ficha' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.lt11_judgments WHERE id=NEW.judgment_id;
 IF d.id IS NULL OR NOT lt_private.can_read_document(d.case_id,'reservado') THEN RAISE EXCEPTION 'Documento no accesible' USING ERRCODE='42501';END IF;
 IF d.storage_status<>'disponible' OR d.document_kind<>'sentencia' OR d.match_status<>'radicado_coincide' OR d.sha256<>NEW.expected_sha256 THEN
  RAISE EXCEPTION 'Se requiere una sentencia disponible con radicado y huella coincidentes' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.judgment_id::text,12));
 SELECT * INTO review FROM public.lt12_judgment_reviews WHERE judgment_id=NEW.judgment_id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF review.id IS DISTINCT FROM NEW.review_id OR review.state IS DISTINCT FROM 'cotejada' OR review.expected_sha256<>d.sha256 THEN RAISE EXCEPTION 'Complete o actualice el cotejo del abogado antes de guardar la ficha' USING ERRCODE='23514';END IF;
 SELECT id INTO last_id FROM public.lt13_decision_sheets WHERE judgment_id=NEW.judgment_id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF last_id IS DISTINCT FROM NEW.previous_id THEN RAISE EXCEPTION 'La ficha cambió; actualice el expediente antes de guardar' USING ERRCODE='40001';END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=d.firm_id;NEW.case_id=d.case_id;NEW.reviewed_by=auth.uid();NEW.created_at=clock_timestamp();
 NEW.court=btrim(NEW.court);NEW.outcome=btrim(NEW.outcome);NEW.ruling=btrim(NEW.ruling);NEW.note=btrim(NEW.note);NEW.locator=btrim(NEW.locator);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_decision_sheet() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt13_prepare BEFORE INSERT ON public.lt13_decision_sheets FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_decision_sheet();
CREATE TRIGGER lt13_audit AFTER INSERT ON public.lt13_decision_sheets FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
NOTIFY pgrst,'reload schema';
COMMIT;
