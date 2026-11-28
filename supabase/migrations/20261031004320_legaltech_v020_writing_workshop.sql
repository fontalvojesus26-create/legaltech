BEGIN;
CREATE FUNCTION lt_private.reserve_rank(p_class text)RETURNS integer LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE p_class WHEN 'administrativo'THEN 1 WHEN 'trabajo'THEN 2 WHEN 'reservado'THEN 3 WHEN 'secreto_profesional'THEN 4 ELSE 999 END
$$;
CREATE FUNCTION lt_private.evidence_class(p_kind text,p_metadata jsonb)RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(p_metadata->>'classification',CASE p_kind WHEN 'expediente'THEN 'administrativo'WHEN 'termino'THEN 'administrativo'WHEN 'cita'THEN 'trabajo'ELSE 'reservado'END)
$$;
CREATE FUNCTION lt_private.draft_ref_requests(p_refs jsonb)RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',r->>'kind','source_id',r->>'source_id','quote',r->>'quote')ORDER BY r->>'kind',r->>'source_id'),'[]'::jsonb)FROM jsonb_array_elements(p_refs)r
$$;
CREATE FUNCTION lt_private.draft_source_checks(p_case uuid,p_class text,p_refs jsonb)RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;s record;reason text;checks jsonb:='[]';BEGIN
 FOR r IN SELECT value FROM jsonb_array_elements(p_refs)LOOP
  SELECT * INTO s FROM lt_private.case_evidence(p_case)WHERE kind=r->>'kind'AND source_id=(r->>'source_id')::uuid;
  reason=NULL;
  IF s.source_id IS NULL THEN reason='La fuente ya no está disponible o no corresponde a la versión actual';
  ELSIF lt_private.reserve_rank(lt_private.evidence_class(s.kind,s.metadata))>lt_private.reserve_rank(p_class)THEN reason='La reserva del escrito es insuficiente para esta fuente';
  ELSIF r->>'body_sha256'IS DISTINCT FROM encode(sha256(convert_to(s.body,'UTF8')),'hex')OR r->>'title'IS DISTINCT FROM s.title OR r->>'locator'IS DISTINCT FROM s.locator OR r->'metadata'IS DISTINCT FROM s.metadata OR r->>'review_state'IS DISTINCT FROM s.review_state OR r->>'state'IS DISTINCT FROM s.state THEN reason='La fuente o su revisión cambiaron; actualice el borrador';
  ELSIF s.review_state='desactualizado'THEN reason='La fuente requiere nuevo cotejo';
  ELSIF s.metadata->>'match_status'IS NOT NULL AND s.metadata->>'match_status'<>'radicado_coincide'THEN reason='La identidad del documento está pendiente de cotejo';
  ELSIF s.metadata->>'storage_status'IS NOT NULL AND s.metadata->>'storage_status'<>'disponible'THEN reason='El archivo original no está disponible';
  END IF;
  checks=checks||jsonb_build_array(jsonb_build_object('kind',r->>'kind','source_id',r->>'source_id','ok',reason IS NULL,'reason',reason));
 END LOOP;
 RETURN checks;
END $$;
REVOKE ALL ON FUNCTION lt_private.reserve_rank(text),lt_private.evidence_class(text,jsonb),lt_private.draft_ref_requests(jsonb),lt_private.draft_source_checks(uuid,text,jsonb)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.reserve_rank(text),lt_private.evidence_class(text,jsonb),lt_private.draft_ref_requests(jsonb),lt_private.draft_source_checks(uuid,text,jsonb)TO authenticated;

CREATE TABLE public.lt20_draft_versions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),draft_id uuid NOT NULL DEFAULT gen_random_uuid(),revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 previous_id uuid REFERENCES public.lt20_draft_versions(id),firm_id uuid NOT NULL,case_id uuid NOT NULL,
 classification text NOT NULL CHECK(classification IN('administrativo','trabajo','reservado','secreto_profesional')),
 template_key text NOT NULL CHECK(template_key IN('memorial','solicitud_documentos','informe_interno','libre')),
 title text NOT NULL CHECK(char_length(btrim(title))BETWEEN 3 AND 250),body text NOT NULL CHECK(char_length(btrim(body))BETWEEN 20 AND 60000),
 source_refs jsonb NOT NULL DEFAULT '[]'CHECK(jsonb_typeof(source_refs)='array'AND jsonb_array_length(source_refs)<=20),
 stage text NOT NULL DEFAULT 'borrador'CHECK(stage IN('borrador','en_revision','aprobado','observado')),
 change_note text NOT NULL CHECK(char_length(btrim(change_note))BETWEEN 5 AND 2000),
 review_note text,review_confirmed boolean NOT NULL DEFAULT false,reviewed_by uuid,reviewed_at timestamptz,
 content_sha256 text NOT NULL CHECK(content_sha256~'^[a-f0-9]{64}$'),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(draft_id,revision),UNIQUE(previous_id),
 FOREIGN KEY(firm_id,case_id)REFERENCES public.lt6_cases(firm_id,id),FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,reviewed_by)REFERENCES public.lt6_staff(firm_id,user_id),
 CHECK((stage IN('aprobado','observado')AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND char_length(btrim(review_note))BETWEEN 15 AND 2000)
 OR(stage IN('borrador','en_revision')AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_note IS NULL AND NOT review_confirmed)),
 CHECK(stage<>'aprobado'OR review_confirmed)
);
CREATE INDEX lt20_drafts_case ON public.lt20_draft_versions(firm_id,case_id,draft_id,revision DESC);
CREATE INDEX lt20_drafts_creator ON public.lt20_draft_versions(firm_id,created_by);
CREATE INDEX lt20_drafts_reviewer ON public.lt20_draft_versions(firm_id,reviewed_by);
ALTER TABLE public.lt20_draft_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt20_draft_versions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt20_draft_versions TO authenticated;
CREATE POLICY lt20_read ON public.lt20_draft_versions FOR SELECT TO authenticated USING(firm_id=(select lt_private.my_firm())AND lt_private.can_read_document(case_id,classification));
CREATE POLICY lt20_append ON public.lt20_draft_versions FOR INSERT TO authenticated WITH CHECK(firm_id=(select lt_private.my_firm())AND created_by=(select auth.uid())AND lt_private.can_write_document(case_id,classification));
CREATE POLICY lt20_mfa ON public.lt20_draft_versions AS RESTRICTIVE TO authenticated
 USING((select auth.jwt()->>'aal')='aal2'AND(select coalesce(auth.jwt()->>'is_anonymous','false'))='false')
 WITH CHECK((select auth.jwt()->>'aal')='aal2'AND(select coalesce(auth.jwt()->>'is_anonymous','false'))='false');

CREATE FUNCTION lt_private.prepare_draft_version()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt20_draft_versions;r jsonb;s record;snapshots jsonb:='[]';seen text[]:='{}';key text;quote text;checks jsonb;unchanged boolean;lawyer boolean;BEGIN
 IF auth.uid()IS NULL OR NOT coalesce(lt_private.can_write_document(NEW.case_id,NEW.classification),false)THEN RAISE EXCEPTION 'Escrito no autorizado' USING ERRCODE='42501';END IF;
 IF NEW.firm_id IS NOT NULL AND NEW.firm_id<>lt_private.my_firm()OR NEW.created_by IS NOT NULL AND NEW.created_by<>auth.uid()THEN RAISE EXCEPTION 'Firma o autor no autorizado' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(NEW.source_refs)IS DISTINCT FROM 'array'OR jsonb_array_length(NEW.source_refs)>20 THEN RAISE EXCEPTION 'Vincule como máximo veinte fuentes' USING ERRCODE='23514';END IF;
 lawyer=lt_private.my_role()='abogado';NEW.title=btrim(NEW.title);NEW.body=btrim(NEW.body);
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.draft_id::text,20));
 SELECT * INTO old FROM public.lt20_draft_versions WHERE draft_id=NEW.draft_id ORDER BY revision DESC LIMIT 1;
 IF old.id IS NULL THEN
  IF NEW.previous_id IS NOT NULL OR NEW.stage<>'borrador'THEN RAISE EXCEPTION 'El escrito debe iniciar como borrador' USING ERRCODE='23514';END IF;
  NEW.revision=1;
 ELSE
  IF NEW.previous_id IS DISTINCT FROM old.id THEN RAISE EXCEPTION 'El escrito cambió; actualice antes de guardar' USING ERRCODE='40001';END IF;
  IF ROW(NEW.case_id,NEW.classification)IS DISTINCT FROM ROW(old.case_id,old.classification)THEN RAISE EXCEPTION 'El expediente y la reserva del escrito son inmutables' USING ERRCODE='23514';END IF;
  NEW.revision=old.revision+1;
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.source_refs)LOOP
  IF jsonb_typeof(r)IS DISTINCT FROM 'object'OR r->>'kind'IS NULL OR r->>'source_id'IS NULL OR EXISTS(SELECT 1 FROM jsonb_object_keys(r)k WHERE k NOT IN('kind','source_id','quote'))THEN RAISE EXCEPTION 'Referencia de fuente inválida' USING ERRCODE='23514';END IF;
  key=(r->>'kind')||':'||((r->>'source_id')::uuid)::text;
  IF key=ANY(seen)THEN RAISE EXCEPTION 'No repita una fuente en el mismo escrito' USING ERRCODE='23514';END IF;seen=array_append(seen,key);
  IF NEW.stage='observado'AND old.id IS NOT NULL THEN CONTINUE;END IF;
  SELECT * INTO s FROM lt_private.case_evidence(NEW.case_id)WHERE kind=r->>'kind'AND source_id=(r->>'source_id')::uuid;
  IF s.source_id IS NULL THEN RAISE EXCEPTION 'Fuente no disponible o de una versión anterior' USING ERRCODE='42501';END IF;
  IF lt_private.reserve_rank(lt_private.evidence_class(s.kind,s.metadata))>lt_private.reserve_rank(NEW.classification)THEN RAISE EXCEPTION 'La reserva del escrito debe proteger todas sus fuentes' USING ERRCODE='23514';END IF;
  quote=coalesce(nullif(r->>'quote',''),left(s.body,1800));
  IF char_length(quote)>3000 OR strpos(s.body,quote)=0 THEN RAISE EXCEPTION 'El fragmento debe corresponder exactamente al texto guardado de la fuente' USING ERRCODE='23514';END IF;
  snapshots=snapshots||jsonb_build_array(jsonb_build_object('kind',s.kind,'source_id',s.source_id,'title',s.title,'locator',s.locator,'quote',quote,'body_sha256',encode(sha256(convert_to(s.body,'UTF8')),'hex'),'review_state',s.review_state,'state',s.state,'metadata',s.metadata));
 END LOOP;
 IF NEW.stage='observado'AND old.id IS NOT NULL THEN
  IF lt_private.draft_ref_requests(NEW.source_refs)IS DISTINCT FROM lt_private.draft_ref_requests(old.source_refs)THEN RAISE EXCEPTION 'La devolución conserva las fuentes de la versión revisada' USING ERRCODE='23514';END IF;
  snapshots=old.source_refs;
 ELSE
  SELECT coalesce(jsonb_agg(value ORDER BY value->>'kind',value->>'source_id'),'[]')INTO snapshots FROM jsonb_array_elements(snapshots);
 END IF;
 unchanged=old.id IS NOT NULL AND ROW(NEW.title,NEW.body,NEW.template_key,snapshots)IS NOT DISTINCT FROM ROW(old.title,old.body,old.template_key,old.source_refs);
 IF NEW.stage='en_revision'AND(old.id IS NULL OR old.stage NOT IN('borrador','observado')OR NOT unchanged)THEN RAISE EXCEPTION 'Guarde primero el borrador y envíe esa misma versión a revisión' USING ERRCODE='23514';END IF;
 IF NEW.stage IN('aprobado','observado')THEN
  IF NOT lawyer THEN RAISE EXCEPTION 'Solo un abogado puede aprobar o devolver un escrito' USING ERRCODE='42501';END IF;
  IF old.id IS NULL OR NOT unchanged OR(old.stage<>'en_revision'AND NOT(NEW.stage='observado'AND old.stage='aprobado'))THEN RAISE EXCEPTION 'La revisión debe conservar el contenido y las fuentes de la versión enviada' USING ERRCODE='23514';END IF;
  IF NEW.review_note IS NULL OR char_length(btrim(NEW.review_note))NOT BETWEEN 15 AND 2000 THEN RAISE EXCEPTION 'Registre una constancia de revisión de al menos quince caracteres' USING ERRCODE='23514';END IF;
  IF NEW.stage='aprobado'THEN
   IF NOT NEW.review_confirmed OR jsonb_array_length(snapshots)=0 OR NEW.body~*'\[COMPLETAR[^]]*\]'OR NEW.title~*'\[COMPLETAR[^]]*\]'THEN RAISE EXCEPTION 'Coteje el escrito, vincule fuentes y complete los campos antes de aprobar' USING ERRCODE='23514';END IF;
   checks=lt_private.draft_source_checks(NEW.case_id,NEW.classification,snapshots);
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks)c WHERE NOT(c->>'ok')::boolean)THEN RAISE EXCEPTION 'Hay fuentes pendientes de identidad o revisión actualizada' USING ERRCODE='23514';END IF;
  END IF;
  NEW.review_note=btrim(NEW.review_note);NEW.reviewed_by=auth.uid();NEW.reviewed_at=clock_timestamp();NEW.review_confirmed=NEW.stage='aprobado';
 ELSE NEW.review_note=NULL;NEW.reviewed_by=NULL;NEW.reviewed_at=NULL;NEW.review_confirmed=false;
 END IF;
 NEW.source_refs=snapshots;NEW.content_sha256=encode(sha256(convert_to(NEW.title||E'\n'||NEW.body||E'\n'||snapshots::text||E'\n'||NEW.classification||E'\n'||NEW.template_key,'UTF8')),'hex');
 NEW.id=gen_random_uuid();NEW.firm_id=lt_private.my_firm();NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();NEW.change_note=btrim(NEW.change_note);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_draft_version()FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt20_prepare BEFORE INSERT ON public.lt20_draft_versions FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_draft_version();
CREATE TRIGGER lt20_audit AFTER INSERT ON public.lt20_draft_versions FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();

CREATE FUNCTION public.lt20_list_drafts(p_case uuid,p_stage text DEFAULT NULL,p_query text DEFAULT '',p_page integer DEFAULT 0)
RETURNS TABLE(id uuid,draft_id uuid,revision integer,classification text,template_key text,title text,stage text,created_by uuid,created_at timestamptz,reviewed_by uuid,reviewed_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS(SELECT DISTINCT ON(d.draft_id)d.* FROM public.lt20_draft_versions d WHERE d.case_id=p_case ORDER BY d.draft_id,d.revision DESC)
 SELECT l.id,l.draft_id,l.revision,l.classification,l.template_key,l.title,l.stage,l.created_by,l.created_at,l.reviewed_by,l.reviewed_at FROM latest l
 WHERE(p_stage IS NULL OR l.stage=p_stage)AND strpos(lower(l.title||' '||l.body),lower(left(coalesce(p_query,''),180)))>0
 ORDER BY l.created_at DESC,l.draft_id LIMIT 21 OFFSET greatest(0,least(coalesce(p_page,0),10000))*20
$$;
CREATE FUNCTION public.lt20_get_draft(p_draft uuid)RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('version',to_jsonb(d),'source_checks',lt_private.draft_source_checks(d.case_id,d.classification,d.source_refs),'can_write',lt_private.can_write_document(d.case_id,d.classification),'can_review',lt_private.my_role()='abogado')FROM public.lt20_draft_versions d WHERE draft_id=p_draft ORDER BY revision DESC LIMIT 1
$$;
CREATE FUNCTION public.lt20_export_draft(p_version uuid,p_approved boolean DEFAULT false)RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE d public.lt20_draft_versions;current_id uuid;checks jsonb;BEGIN
 SELECT * INTO d FROM public.lt20_draft_versions WHERE id=p_version;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Escrito no disponible' USING ERRCODE='42501';END IF;
 SELECT id INTO current_id FROM public.lt20_draft_versions WHERE draft_id=d.draft_id ORDER BY revision DESC LIMIT 1;
 IF current_id<>d.id THEN RAISE EXCEPTION 'Hay una versión posterior; actualice antes de exportar' USING ERRCODE='40001';END IF;
 checks=lt_private.draft_source_checks(d.case_id,d.classification,d.source_refs);
 IF p_approved AND(d.stage<>'aprobado'OR NOT d.review_confirmed OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks)c WHERE NOT(c->>'ok')::boolean))THEN RAISE EXCEPTION 'La exportación aprobada requiere revisión del abogado y fuentes actuales' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('version',to_jsonb(d),'approved_export',coalesce(p_approved,false),'source_checks',checks,'case_title',(SELECT title FROM public.lt6_cases WHERE id=d.case_id),'reviewer_name',(SELECT display_name FROM public.lt6_staff WHERE user_id=d.reviewed_by),'exported_at',statement_timestamp());
END $$;
REVOKE ALL ON FUNCTION public.lt20_list_drafts(uuid,text,text,integer),public.lt20_get_draft(uuid),public.lt20_export_draft(uuid,boolean)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt20_list_drafts(uuid,text,text,integer),public.lt20_get_draft(uuid),public.lt20_export_draft(uuid,boolean)TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
