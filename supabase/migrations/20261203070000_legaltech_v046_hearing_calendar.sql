BEGIN;

CREATE TABLE public.lt46_hearing_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hearing_id uuid NOT NULL DEFAULT gen_random_uuid(),
 revision integer NOT NULL CHECK (revision > 0),
 previous_id uuid REFERENCES public.lt46_hearing_versions(id),
 firm_id uuid NOT NULL,
 case_id uuid NOT NULL,
 responsible_id uuid NOT NULL,
 citation_id uuid NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
 starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
 modality text NOT NULL CHECK (modality IN ('presencial','virtual','mixta')),
 status text NOT NULL DEFAULT 'programada' CHECK (status IN ('programada','cancelada')),
 change_note text NOT NULL CHECK (char_length(change_note) BETWEEN 5 AND 1000),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (hearing_id, revision),
 FOREIGN KEY (firm_id, case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY (firm_id, responsible_id) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY (firm_id, created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY (citation_id) REFERENCES public.lt6_documents(id)
);
CREATE INDEX lt46_case_hearing ON public.lt46_hearing_versions(case_id,hearing_id,revision DESC);
CREATE INDEX lt46_citation ON public.lt46_hearing_versions(citation_id);
ALTER TABLE public.lt46_hearing_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt46_hearing_versions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt46_hearing_versions TO authenticated;

-- Calendar entries use the administrative audience. The linked document must
-- have that audience at entry time; opening it still uses the document's own policy.
CREATE POLICY lt46_read ON public.lt46_hearing_versions FOR SELECT TO authenticated
 USING (firm_id=(SELECT lt_private.my_firm()) AND lt_private.can_read_document(case_id,'administrativo'));
CREATE POLICY lt46_append ON public.lt46_hearing_versions FOR INSERT TO authenticated
 WITH CHECK (firm_id=(SELECT lt_private.my_firm()) AND created_by=(SELECT auth.uid())
     AND (SELECT lt_private.my_role())='abogado' AND lt_private.can_read_document(case_id,'administrativo'));
CREATE POLICY lt46_two_layers ON public.lt46_hearing_versions AS RESTRICTIVE TO authenticated
 USING ((SELECT lt_private.lt21_workspace_authorized()))
 WITH CHECK ((SELECT lt_private.lt21_workspace_authorized()));

CREATE FUNCTION lt_private.lt46_prepare_hearing() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE prior public.lt46_hearing_versions; c public.lt6_cases;
BEGIN
 IF NOT lt_private.lt21_workspace_authorized() OR lt_private.my_role() IS DISTINCT FROM 'abogado' THEN
  RAISE EXCEPTION 'Registro de audiencia exclusivo de abogado con acceso verificado' USING ERRCODE='42501';
 END IF;
 SELECT * INTO c FROM public.lt6_cases WHERE id=NEW.case_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Expediente no disponible' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.hearing_id::text,46));
 SELECT * INTO prior FROM public.lt46_hearing_versions WHERE hearing_id=NEW.hearing_id ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN
  IF NEW.previous_id IS NOT NULL OR NEW.status IS DISTINCT FROM 'programada' THEN
   RAISE EXCEPTION 'La primera versión debe ser programada' USING ERRCODE='23514';
  END IF;
  NEW.revision=1;
 ELSE
  IF NEW.previous_id IS DISTINCT FROM prior.id THEN
   RAISE EXCEPTION 'La audiencia cambió; consulte la versión vigente' USING ERRCODE='40001';
  END IF;
  IF NEW.case_id IS DISTINCT FROM prior.case_id OR prior.status='cancelada' THEN
   RAISE EXCEPTION 'No se puede mover de expediente ni reabrir una audiencia cancelada' USING ERRCODE='23514';
  END IF;
  IF NEW.status='cancelada' THEN
   NEW.starts_at=prior.starts_at; NEW.citation_id=prior.citation_id; NEW.title=prior.title;
   NEW.responsible_id=prior.responsible_id; NEW.modality=prior.modality;
  ELSIF NEW.starts_at IS NOT DISTINCT FROM prior.starts_at THEN
   RAISE EXCEPTION 'La reprogramación requiere una nueva fecha u hora' USING ERRCODE='23514';
  END IF;
  NEW.revision=prior.revision+1;
 END IF;
 IF NEW.status <> 'cancelada' THEN
  IF NOT EXISTS (SELECT 1 FROM public.lt6_staff s WHERE s.firm_id=c.firm_id AND s.user_id=NEW.responsible_id
   AND s.active AND s.role IN ('abogado','auxiliar','secretaria')
   AND (s.user_id=c.owner_id OR EXISTS (SELECT 1 FROM public.lt6_members m WHERE m.case_id=c.id AND m.user_id=s.user_id))) THEN
   RAISE EXCEPTION 'Seleccione un responsable activo del expediente' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lt6_documents d WHERE d.id=NEW.citation_id AND d.case_id=c.id
   AND d.firm_id=c.firm_id AND d.classification='administrativo') THEN
   RAISE EXCEPTION 'Seleccione una citación administrativa del mismo expediente' USING ERRCODE='23514';
  END IF;
 END IF;
 NEW.id=gen_random_uuid(); NEW.firm_id=c.firm_id; NEW.created_by=auth.uid();
 NEW.created_at=clock_timestamp(); NEW.title=btrim(NEW.title); NEW.change_note=btrim(NEW.change_note);
 RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION lt_private.lt46_prepare_hearing() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt46_prepare BEFORE INSERT ON public.lt46_hearing_versions
 FOR EACH ROW EXECUTE FUNCTION lt_private.lt46_prepare_hearing();
CREATE TRIGGER lt46_audit AFTER INSERT ON public.lt46_hearing_versions
 FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();

CREATE FUNCTION public.lt46_list_hearing_agenda(p_from date,p_to date,p_case uuid DEFAULT NULL,p_mine boolean DEFAULT false,p_page integer DEFAULT 0)
 RETURNS SETOF public.lt46_hearing_versions LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS (
  SELECT DISTINCT ON (v.hearing_id) v.* FROM public.lt46_hearing_versions v
  WHERE (p_case IS NULL OR v.case_id=p_case)
  ORDER BY v.hearing_id,v.revision DESC
 )
 SELECT * FROM latest h
 WHERE p_from <= p_to AND (p_to-p_from) <= 62 AND h.status='programada'
   AND (NOT coalesce(p_mine,false) OR h.responsible_id=(SELECT auth.uid()))
   AND h.starts_at >= (p_from::timestamp AT TIME ZONE 'America/Bogota')
   AND h.starts_at < ((p_to+1)::timestamp AT TIME ZONE 'America/Bogota')
 ORDER BY h.starts_at,h.hearing_id LIMIT 51 OFFSET greatest(0,least(coalesce(p_page,0),10000))*50;
$$;
REVOKE ALL ON FUNCTION public.lt46_list_hearing_agenda(date,date,uuid,boolean,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt46_list_hearing_agenda(date,date,uuid,boolean,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
