BEGIN;

ALTER TABLE public.lt6_deadlines
 ADD COLUMN notification_id uuid REFERENCES public.lt7_events(id) ON DELETE RESTRICT,
 ADD COLUMN accountable_lawyer_id uuid,
 ADD CONSTRAINT lt48_deadline_accountable_fk FOREIGN KEY(firm_id,accountable_lawyer_id)
   REFERENCES public.lt6_staff(firm_id,user_id) ON DELETE RESTRICT,
 ADD CONSTRAINT lt48_deadline_link_complete CHECK (
  (notification_id IS NULL AND accountable_lawyer_id IS NULL)
  OR (notification_id IS NOT NULL AND accountable_lawyer_id IS NOT NULL AND trigger_on IS NOT NULL)
 );
CREATE INDEX lt48_deadline_notification_idx ON public.lt6_deadlines(notification_id) WHERE notification_id IS NOT NULL;
CREATE INDEX lt48_deadline_accountable_idx ON public.lt6_deadlines(firm_id,accountable_lawyer_id) WHERE accountable_lawyer_id IS NOT NULL;

-- Linked sources carry the same administrative audience as the deadline.
CREATE POLICY lt48_link_audience ON public.lt6_deadlines AS RESTRICTIVE TO authenticated
 USING (notification_id IS NULL OR lt_private.can_read_document(case_id,'administrativo'))
 WITH CHECK (notification_id IS NULL OR lt_private.can_read_document(case_id,'administrativo'));

CREATE FUNCTION lt_private.lt48_prepare_linked_deadline() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE owner uuid;
BEGIN
 IF NEW.notification_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.trigger_on IS NULL OR NOT isfinite(NEW.trigger_on) OR NOT isfinite(NEW.due_on)
   OR NEW.due_on<NEW.trigger_on THEN
  RAISE EXCEPTION 'Revise por separado la fecha base y el vencimiento propuesto' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM public.lt7_events e JOIN public.lt6_documents d ON d.id=e.evidence_id
  JOIN storage.objects o ON o.bucket_id='777-legaltech-v06' AND o.name=d.object_path
  WHERE e.id=NEW.notification_id AND e.firm_id=NEW.firm_id AND e.case_id=NEW.case_id
    AND e.kind='notificacion' AND e.classification='administrativo'
 ) THEN
  RAISE EXCEPTION 'Seleccione una notificación administrativa con soporte cargado del mismo expediente' USING ERRCODE='23514';
 END IF;
 SELECT c.owner_id INTO owner FROM public.lt6_cases c
 WHERE c.id=NEW.case_id AND c.firm_id=NEW.firm_id AND lt_private.is_lawyer(c.owner_id);
 IF owner IS NULL THEN
  RAISE EXCEPTION 'El expediente requiere un abogado titular activo' USING ERRCODE='23514';
 END IF;
 NEW.accountable_lawyer_id=owner;
 RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION lt_private.lt48_prepare_linked_deadline() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt48_prepare_linked_deadline BEFORE INSERT ON public.lt6_deadlines
 FOR EACH ROW EXECUTE FUNCTION lt_private.lt48_prepare_linked_deadline();

NOTIFY pgrst,'reload schema';
COMMIT;
