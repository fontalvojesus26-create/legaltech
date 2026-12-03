BEGIN;

ALTER TABLE public.lt7_events
 ADD COLUMN evidence_id uuid REFERENCES public.lt6_documents(id) ON DELETE RESTRICT;
CREATE INDEX lt47_event_evidence_idx ON public.lt7_events(evidence_id) WHERE evidence_id IS NOT NULL;

-- No copies or public links. The event and its evidence must share the same
-- expediente and audience; reading the linked record still goes through RLS.
CREATE FUNCTION lt_private.lt47_check_event_evidence() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.evidence_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.lt6_documents d
  WHERE d.id=NEW.evidence_id AND d.firm_id=NEW.firm_id AND d.case_id=NEW.case_id
    AND d.classification=NEW.classification
    AND EXISTS (SELECT 1 FROM storage.objects o
      WHERE o.bucket_id='777-legaltech-v06' AND o.name=d.object_path)
 ) THEN
  RAISE EXCEPTION 'El soporte debe estar cargado, ser visible y coincidir en expediente y clasificación' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION lt_private.lt47_check_event_evidence() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt47_check_event_evidence BEFORE INSERT ON public.lt7_events
 FOR EACH ROW EXECUTE FUNCTION lt_private.lt47_check_event_evidence();

NOTIFY pgrst,'reload schema';
COMMIT;
