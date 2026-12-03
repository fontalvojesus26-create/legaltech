BEGIN;
ALTER TABLE public.lt6_deadlines ADD COLUMN date_revision integer NOT NULL DEFAULT 0 CHECK(date_revision>=0);

CREATE TABLE lt_private.lt50_deadline_rectifications(
 request_id uuid PRIMARY KEY,
 deadline_id uuid NOT NULL REFERENCES public.lt6_deadlines(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 notification_id uuid NOT NULL REFERENCES public.lt7_events(id) ON DELETE RESTRICT,
 previous_trigger_on date NOT NULL, previous_due_on date NOT NULL,
 new_trigger_on date NOT NULL, new_due_on date NOT NULL,
 previous_reviewed_by uuid, previous_reviewed_at timestamptz,
 actor_id uuid NOT NULL, reason text NOT NULL CHECK(char_length(reason) BETWEEN 15 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(deadline_id,revision)
);
ALTER TABLE lt_private.lt50_deadline_rectifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON lt_private.lt50_deadline_rectifications FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION lt_private.lt50_deadline_revision_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.date_revision<>0 THEN RAISE EXCEPTION 'La fecha inicial debe empezar sin rectificaciones' USING ERRCODE='23514'; END IF;
 ELSIF current_user IN('authenticated','anon','service_role') AND
   (NEW.date_revision IS DISTINCT FROM OLD.date_revision OR
    (OLD.date_revision>0 AND (NEW.reviewed_at,NEW.reviewed_by,NEW.completed_at,NEW.completed_by,NEW.completion_note)
      IS DISTINCT FROM (OLD.reviewed_at,OLD.reviewed_by,OLD.completed_at,OLD.completed_by,OLD.completion_note))) THEN
  RAISE EXCEPTION 'Vuelve a abrir el término para revisar su versión vigente' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.lt50_deadline_revision_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER lt50_deadline_revision_guard BEFORE INSERT OR UPDATE ON public.lt6_deadlines
 FOR EACH ROW EXECUTE FUNCTION lt_private.lt50_deadline_revision_guard();

CREATE FUNCTION lt_private.lt50_manual_deadline(
 p_action text,p_id uuid,p_revision integer DEFAULT NULL,p_request uuid DEFAULT NULL,
 p_trigger_on date DEFAULT NULL,p_due_on date DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.lt6_deadlines%ROWTYPE; h lt_private.lt50_deadline_rectifications%ROWTYPE;
 actor uuid:=auth.uid(); reason_text text:=btrim(coalesce(p_reason,'')); titular boolean;
BEGIN
 IF actor IS NULL OR NOT coalesce(lt_private.lt21_workspace_authorized(),false) THEN
  RAISE EXCEPTION 'No hay una sesión autorizada' USING ERRCODE='42501';
 END IF;
 SELECT * INTO d FROM public.lt6_deadlines q
 WHERE q.id=p_id AND q.firm_id=lt_private.my_firm() AND q.notification_id IS NOT NULL
   AND lt_private.is_member(q.case_id) AND lt_private.can_read_document(q.case_id,'administrativo')
 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Término manual no disponible' USING ERRCODE='42501'; END IF;

 IF p_action='history' THEN
  RETURN jsonb_build_object('revision',d.date_revision,'entries',coalesce((
   SELECT jsonb_agg(to_jsonb(r) ORDER BY r.revision DESC) FROM (
    SELECT revision,previous_trigger_on,previous_due_on,new_trigger_on,new_due_on,
      actor_id,reason,created_at,previous_reviewed_by,previous_reviewed_at
    FROM lt_private.lt50_deadline_rectifications WHERE deadline_id=d.id ORDER BY revision DESC LIMIT 50
   ) r
  ),'[]'::jsonb));
 END IF;

 titular:=coalesce(lt_private.is_owner(d.case_id),false) AND lt_private.my_role()='abogado';
 IF NOT coalesce(titular,false) OR d.completed_at IS NOT NULL THEN
  RAISE EXCEPTION 'Solo el titular puede modificar o revisar un término abierto' USING ERRCODE='42501';
 END IF;
 IF p_action='rectify' THEN
  IF p_request IS NULL OR p_trigger_on IS NULL OR p_due_on IS NULL OR NOT isfinite(p_trigger_on)
     OR NOT isfinite(p_due_on) OR p_due_on<p_trigger_on OR char_length(reason_text) NOT BETWEEN 15 AND 500 THEN
   RAISE EXCEPTION 'Confirma las fechas y registra el motivo de la rectificación' USING ERRCODE='22023';
  END IF;
  SELECT * INTO h FROM lt_private.lt50_deadline_rectifications WHERE request_id=p_request AND deadline_id=d.id;
  IF FOUND THEN
   IF (h.actor_id,h.revision,h.new_trigger_on,h.new_due_on,h.reason)
      IS DISTINCT FROM (actor,p_revision+1,p_trigger_on,p_due_on,reason_text) THEN
    RAISE EXCEPTION 'La solicitud no coincide con el cambio anterior' USING ERRCODE='40001';
   END IF;
   RETURN jsonb_build_object('revision',h.revision);
  END IF;
 END IF;
 IF d.date_revision IS DISTINCT FROM p_revision THEN
  RAISE EXCEPTION 'El término cambió; vuelve a abrir su versión vigente' USING ERRCODE='40001';
 END IF;
 IF p_action='review' THEN
  IF d.reviewed_at IS NULL THEN
   UPDATE public.lt6_deadlines SET reviewed_at=clock_timestamp(),reviewed_by=actor WHERE id=d.id;
  END IF;
  RETURN jsonb_build_object('revision',d.date_revision);
 ELSIF p_action='close' THEN
  IF d.reviewed_at IS NULL OR char_length(reason_text) NOT BETWEEN 5 AND 500 THEN
   RAISE EXCEPTION 'Cierra solo una versión revisada y con constancia' USING ERRCODE='22023';
  END IF;
  UPDATE public.lt6_deadlines SET completed_at=clock_timestamp(),completed_by=actor,completion_note=reason_text WHERE id=d.id;
  RETURN jsonb_build_object('revision',d.date_revision);
 ELSIF p_action='rectify' THEN
  IF (d.trigger_on,d.due_on) IS NOT DISTINCT FROM (p_trigger_on,p_due_on) THEN
   RAISE EXCEPTION 'No hay un cambio de fechas' USING ERRCODE='22023';
  END IF;
  INSERT INTO lt_private.lt50_deadline_rectifications
    (request_id,deadline_id,revision,notification_id,previous_trigger_on,previous_due_on,new_trigger_on,new_due_on,
     previous_reviewed_by,previous_reviewed_at,actor_id,reason)
    VALUES(p_request,d.id,d.date_revision+1,d.notification_id,d.trigger_on,d.due_on,p_trigger_on,p_due_on,
     d.reviewed_by,d.reviewed_at,actor,reason_text);
  UPDATE public.lt6_deadlines SET trigger_on=p_trigger_on,due_on=p_due_on,date_revision=d.date_revision+1 WHERE id=d.id;
  RETURN jsonb_build_object('revision',d.date_revision+1);
 END IF;
 RAISE EXCEPTION 'Acción de término desconocida' USING ERRCODE='22023';
END $$;
CREATE FUNCTION public.lt50_manual_deadline(
 p_action text,p_id uuid,p_revision integer DEFAULT NULL,p_request uuid DEFAULT NULL,
 p_trigger_on date DEFAULT NULL,p_due_on date DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT lt_private.lt50_manual_deadline(p_action,p_id,p_revision,p_request,p_trigger_on,p_due_on,p_reason)
$$;
REVOKE ALL ON FUNCTION public.lt50_manual_deadline(text,uuid,integer,uuid,date,date,text),
 lt_private.lt50_manual_deadline(text,uuid,integer,uuid,date,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lt50_manual_deadline(text,uuid,integer,uuid,date,date,text),
 lt_private.lt50_manual_deadline(text,uuid,integer,uuid,date,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
