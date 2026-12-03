BEGIN;
CREATE TABLE lt_private.lt52_case_title_versions(
 request_id uuid PRIMARY KEY,
 firm_id uuid NOT NULL,case_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 previous_title text NOT NULL CHECK(char_length(previous_title) BETWEEN 2 AND 250),
 new_title text NOT NULL CHECK(char_length(new_title) BETWEEN 2 AND 250),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 10 AND 500),
 actor_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(firm_id,case_id,revision),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(firm_id,actor_id) REFERENCES public.lt6_staff(firm_id,user_id) ON DELETE RESTRICT
);
ALTER TABLE lt_private.lt52_case_title_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON lt_private.lt52_case_title_versions FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION lt_private.lt52_case_title(
 p_action text,p_case uuid,p_revision integer DEFAULT NULL,p_request uuid DEFAULT NULL,
 p_expected_title text DEFAULT NULL,p_title text DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.lt6_cases%ROWTYPE;
 latest integer; h lt_private.lt52_case_title_versions%ROWTYPE;
 proposed_title text:=btrim(coalesce(p_title,'')); reason_text text:=btrim(coalesce(p_reason,''));
 actor uuid:=auth.uid(); imported boolean;
BEGIN
 IF actor IS NULL OR NOT coalesce(lt_private.lt21_workspace_authorized(),false) THEN
  RAISE EXCEPTION 'No hay una sesión autorizada' USING ERRCODE='42501';
 END IF;
 SELECT * INTO c FROM public.lt6_cases q WHERE q.id=p_case AND q.firm_id=lt_private.my_firm()
 AND q.retired_at IS NULL AND lt_private.is_owner(q.id) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Expediente no disponible para el abogado titular' USING ERRCODE='42501'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.lt11_case_registry r WHERE r.firm_id=c.firm_id AND r.case_id=c.id) INTO imported;
 SELECT coalesce(max(hv.revision),0) INTO latest FROM lt_private.lt52_case_title_versions hv
 WHERE hv.firm_id=c.firm_id AND hv.case_id=c.id;
 IF p_action='history' THEN
  RETURN jsonb_build_object('revision',latest,'title',c.title,'editable',NOT imported AND c.status='activo','imported',imported,
   'entries',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.revision DESC) FROM (
    SELECT revision,previous_title,new_title,reason,actor_id,created_at
    FROM lt_private.lt52_case_title_versions v WHERE v.firm_id=c.firm_id AND v.case_id=c.id ORDER BY revision DESC LIMIT 50
   ) r),'[]'::jsonb));
 END IF;
 IF p_action IS DISTINCT FROM 'save' THEN RAISE EXCEPTION 'Acción desconocida' USING ERRCODE='22023'; END IF;
 IF imported OR c.status<>'activo' THEN
  RAISE EXCEPTION 'Solo se puede corregir el asunto de un expediente activo no importado' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_revision IS NULL OR p_revision<0 OR char_length(proposed_title) NOT BETWEEN 2 AND 250
 OR char_length(reason_text) NOT BETWEEN 10 AND 500 THEN
  RAISE EXCEPTION 'Completa el asunto y el motivo de la corrección' USING ERRCODE='22023';
 END IF;
 SELECT * INTO h FROM lt_private.lt52_case_title_versions v WHERE v.request_id=p_request AND v.firm_id=c.firm_id AND v.case_id=c.id;
 IF FOUND THEN
  IF (h.actor_id,h.revision,h.previous_title,h.new_title,h.reason)
    IS DISTINCT FROM (actor,p_revision+1,p_expected_title,proposed_title,reason_text) THEN
   RAISE EXCEPTION 'El intento corresponde a otra corrección' USING ERRCODE='40001';
  END IF;
  RETURN jsonb_build_object('revision',h.revision);
 END IF;
 IF latest IS DISTINCT FROM p_revision OR c.title IS DISTINCT FROM p_expected_title THEN
  RAISE EXCEPTION 'El asunto cambió; vuelve a abrir el expediente' USING ERRCODE='40001';
 END IF;
 IF proposed_title=c.title THEN RAISE EXCEPTION 'El asunto no cambió' USING ERRCODE='22023'; END IF;
 INSERT INTO lt_private.lt52_case_title_versions(request_id,firm_id,case_id,revision,previous_title,new_title,reason,actor_id)
 VALUES(p_request,c.firm_id,c.id,latest+1,c.title,proposed_title,reason_text,actor);
 UPDATE public.lt6_cases SET title=proposed_title WHERE id=c.id AND firm_id=c.firm_id;
 RETURN jsonb_build_object('revision',latest+1);
END $$;
CREATE FUNCTION public.lt52_case_title(
 p_action text,p_case uuid,p_revision integer DEFAULT NULL,p_request uuid DEFAULT NULL,
 p_expected_title text DEFAULT NULL,p_title text DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT lt_private.lt52_case_title(p_action,p_case,p_revision,p_request,p_expected_title,p_title,p_reason)
$$;
REVOKE ALL ON FUNCTION public.lt52_case_title(text,uuid,integer,uuid,text,text,text),
 lt_private.lt52_case_title(text,uuid,integer,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lt52_case_title(text,uuid,integer,uuid,text,text,text),
 lt_private.lt52_case_title(text,uuid,integer,uuid,text,text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
