BEGIN;
CREATE TABLE public.lt14_task_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),task_id uuid NOT NULL DEFAULT gen_random_uuid(),revision integer NOT NULL DEFAULT 1 CHECK(revision>0),previous_id uuid REFERENCES public.lt14_task_versions(id),
 firm_id uuid NOT NULL,case_id uuid NOT NULL,assignee_id uuid NOT NULL,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 3 AND 250),description text NOT NULL DEFAULT '' CHECK(char_length(description)<=4000),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('baja','normal','alta','urgente')),
 due_on date,status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_curso','completada','cancelada')),
 classification text NOT NULL DEFAULT 'trabajo' CHECK(classification IN ('administrativo','trabajo','reservado')),
 judgment_id uuid REFERENCES public.lt11_judgments(id),sheet_id uuid REFERENCES public.lt13_decision_sheets(id),
 change_note text NOT NULL CHECK(char_length(btrim(change_note)) BETWEEN 5 AND 2000),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(task_id,revision),
 FOREIGN KEY(firm_id,case_id)REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,assignee_id)REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt14_case ON public.lt14_task_versions(firm_id,case_id);
CREATE INDEX lt14_assignee ON public.lt14_task_versions(firm_id,assignee_id);
CREATE INDEX lt14_creator ON public.lt14_task_versions(firm_id,created_by);
CREATE INDEX lt14_previous ON public.lt14_task_versions(previous_id);
CREATE INDEX lt14_judgment ON public.lt14_task_versions(judgment_id);
CREATE INDEX lt14_sheet ON public.lt14_task_versions(sheet_id);
ALTER TABLE public.lt14_task_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt14_task_versions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt14_task_versions TO authenticated;
CREATE POLICY lt14_read ON public.lt14_task_versions FOR SELECT TO authenticated USING(firm_id=(select lt_private.my_firm()) AND lt_private.can_read_document(case_id,classification));
CREATE POLICY lt14_append ON public.lt14_task_versions FOR INSERT TO authenticated WITH CHECK(firm_id=(select lt_private.my_firm()) AND created_by=(select auth.uid()) AND lt_private.can_read_document(case_id,classification));
CREATE POLICY lt14_mfa ON public.lt14_task_versions AS RESTRICTIVE TO authenticated
 USING((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false')
 WITH CHECK((select auth.jwt()->>'aal')='aal2' AND (select coalesce(auth.jwt()->>'is_anonymous','false'))='false');
CREATE FUNCTION lt_private.prepare_task_version()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt14_task_versions; c public.lt6_cases; target public.lt6_staff; lawyer boolean; f public.lt13_decision_sheets;
BEGIN
 IF auth.uid() IS NULL OR (auth.jwt()->>'aal')IS DISTINCT FROM 'aal2' OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' OR NOT lt_private.can_read_document(NEW.case_id,NEW.classification) THEN RAISE EXCEPTION 'Tarea no autorizada' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.lt6_cases WHERE id=NEW.case_id;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Expediente no accesible' USING ERRCODE='42501';END IF;
 lawyer=lt_private.my_role()='abogado';
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.task_id::text,14));
 SELECT * INTO old FROM public.lt14_task_versions WHERE task_id=NEW.task_id ORDER BY revision DESC LIMIT 1;
 IF old.id IS NULL THEN
  IF NOT lawyer THEN RAISE EXCEPTION 'Solo abogados pueden crear y asignar tareas' USING ERRCODE='42501';END IF;
  IF NEW.previous_id IS NOT NULL OR NEW.status<>'pendiente' THEN RAISE EXCEPTION 'La tarea debe iniciar pendiente, sin versión anterior' USING ERRCODE='23514';END IF;
  NEW.revision=1;
 ELSE
  IF NEW.previous_id IS DISTINCT FROM old.id THEN RAISE EXCEPTION 'La tarea cambió; actualice antes de guardar' USING ERRCODE='40001';END IF;
  IF NEW.case_id<>old.case_id OR NEW.classification<>old.classification THEN RAISE EXCEPTION 'El expediente y la reserva de la tarea son inmutables' USING ERRCODE='23514';END IF;
  IF NOT lawyer THEN
   IF old.assignee_id<>auth.uid() OR ROW(NEW.assignee_id,NEW.title,NEW.description,NEW.priority,NEW.due_on,NEW.judgment_id,NEW.sheet_id)IS DISTINCT FROM ROW(old.assignee_id,old.title,old.description,old.priority,old.due_on,old.judgment_id,old.sheet_id)THEN RAISE EXCEPTION 'El responsable solo puede cambiar el estado y añadir su constancia' USING ERRCODE='42501';END IF;
  END IF;
  NEW.revision=old.revision+1;
 END IF;
 SELECT * INTO target FROM public.lt6_staff WHERE user_id=NEW.assignee_id AND firm_id=c.firm_id AND active;
 IF target.user_id IS NULL OR NOT (c.owner_id=target.user_id OR EXISTS(SELECT 1 FROM public.lt6_members WHERE case_id=c.id AND user_id=target.user_id)) OR
  (target.role='secretaria' AND NEW.classification<>'administrativo') OR
  (target.role='auxiliar' AND NEW.classification='reservado' AND NOT EXISTS(SELECT 1 FROM public.lt6_members WHERE case_id=c.id AND user_id=target.user_id AND reserved_access)) THEN
  RAISE EXCEPTION 'El responsable debe tener acceso activo y suficiente al expediente' USING ERRCODE='23514';END IF;
 IF NEW.judgment_id IS NOT NULL THEN
  IF NEW.classification<>'reservado' OR NOT EXISTS(SELECT 1 FROM public.lt11_judgments WHERE id=NEW.judgment_id AND case_id=c.id AND storage_status='disponible')THEN RAISE EXCEPTION 'El documento debe pertenecer al expediente y la tarea debe ser reservada' USING ERRCODE='23514';END IF;
 END IF;
 IF NEW.sheet_id IS NOT NULL THEN
  SELECT * INTO f FROM public.lt13_decision_sheets WHERE id=NEW.sheet_id AND case_id=c.id;
  IF f.id IS NULL OR NEW.judgment_id IS DISTINCT FROM f.judgment_id THEN RAISE EXCEPTION 'Ficha y documento no corresponden al expediente' USING ERRCODE='23514';END IF;
 END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=c.firm_id;NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();NEW.title=btrim(NEW.title);NEW.change_note=btrim(NEW.change_note);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_task_version() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt14_prepare BEFORE INSERT ON public.lt14_task_versions FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_task_version();
CREATE TRIGGER lt14_audit AFTER INSERT ON public.lt14_task_versions FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
CREATE FUNCTION public.lt14_list_tasks(p_case uuid DEFAULT NULL,p_assignee uuid DEFAULT NULL,p_status text DEFAULT NULL,p_query text DEFAULT '',p_page integer DEFAULT 0)
RETURNS SETOF public.lt14_task_versions LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS(SELECT DISTINCT ON(task_id)* FROM public.lt14_task_versions ORDER BY task_id,revision DESC)
 SELECT * FROM latest WHERE (p_case IS NULL OR case_id=p_case)AND(p_assignee IS NULL OR assignee_id=p_assignee)AND(p_status IS NULL OR status=p_status)
 AND strpos(lower(title||' '||description),lower(left(coalesce(p_query,''),180)))>0
 ORDER BY due_on ASC NULLS LAST,created_at DESC,task_id LIMIT 51 OFFSET greatest(0,least(coalesce(p_page,0),10000))*50;
$$;
REVOKE ALL ON FUNCTION public.lt14_list_tasks(uuid,uuid,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt14_list_tasks(uuid,uuid,text,text,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
