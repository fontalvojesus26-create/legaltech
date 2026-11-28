BEGIN;
CREATE OR REPLACE FUNCTION lt_private.draft_ref_requests(p_refs jsonb)RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('label',r.value->>'label','kind',r.value->>'kind','source_id',r.value->>'source_id','quote',r.value->>'quote')ORDER BY r.ord),'[]'::jsonb)FROM jsonb_array_elements(p_refs)WITH ORDINALITY r(value,ord)
$$;
CREATE OR REPLACE FUNCTION lt_private.draft_source_checks(p_case uuid,p_class text,p_refs jsonb)RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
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
  checks=checks||jsonb_build_array(jsonb_build_object('label',r->>'label','kind',r->>'kind','source_id',r->>'source_id','ok',reason IS NULL,'reason',reason));
 END LOOP;
 RETURN checks;
END $$;
CREATE OR REPLACE FUNCTION lt_private.prepare_draft_version()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt20_draft_versions;r jsonb;s record;snapshots jsonb:='[]';seen text[]:='{}';labels text[]:='{}';key text;quote text;checks jsonb;unchanged boolean;lawyer boolean;BEGIN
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
  IF jsonb_typeof(r)IS DISTINCT FROM 'object'OR r->>'kind'IS NULL OR r->>'source_id'IS NULL OR EXISTS(SELECT 1 FROM jsonb_object_keys(r)k WHERE k NOT IN('label','kind','source_id','quote'))THEN RAISE EXCEPTION 'Referencia de fuente inválida' USING ERRCODE='23514';END IF;
  IF coalesce(r->>'label','')!~'^F[1-9][0-9]{0,3}$'OR(r->>'label')=ANY(labels)THEN RAISE EXCEPTION 'Identificador de fuente inválido o repetido' USING ERRCODE='23514';END IF;
  labels=array_append(labels,r->>'label');
  IF EXISTS(SELECT 1 FROM public.lt20_draft_versions d CROSS JOIN LATERAL jsonb_array_elements(d.source_refs)x WHERE d.draft_id=NEW.draft_id AND x->>'label'=r->>'label'AND ROW(x->>'kind',x->>'source_id')IS DISTINCT FROM ROW(r->>'kind',((r->>'source_id')::uuid)::text))THEN RAISE EXCEPTION 'Este identificador pertenece a otra fuente en el historial' USING ERRCODE='23514';END IF;
  key=(r->>'kind')||':'||((r->>'source_id')::uuid)::text;
  IF key=ANY(seen)THEN RAISE EXCEPTION 'No repita una fuente en el mismo escrito' USING ERRCODE='23514';END IF;seen=array_append(seen,key);
  IF NEW.stage='observado'AND old.id IS NOT NULL THEN CONTINUE;END IF;
  SELECT * INTO s FROM lt_private.case_evidence(NEW.case_id)WHERE kind=r->>'kind'AND source_id=(r->>'source_id')::uuid;
  IF s.source_id IS NULL THEN RAISE EXCEPTION 'Fuente no disponible o de una versión anterior' USING ERRCODE='42501';END IF;
  IF lt_private.reserve_rank(lt_private.evidence_class(s.kind,s.metadata))>lt_private.reserve_rank(NEW.classification)THEN RAISE EXCEPTION 'La reserva del escrito debe proteger todas sus fuentes' USING ERRCODE='23514';END IF;
  quote=coalesce(nullif(r->>'quote',''),left(s.body,1800));
  IF char_length(quote)>3000 OR strpos(s.body,quote)=0 THEN RAISE EXCEPTION 'El fragmento debe corresponder exactamente al texto guardado de la fuente' USING ERRCODE='23514';END IF;
  snapshots=snapshots||jsonb_build_array(jsonb_build_object('label',r->>'label','kind',s.kind,'source_id',s.source_id,'title',s.title,'locator',s.locator,'quote',quote,'body_sha256',encode(sha256(convert_to(s.body,'UTF8')),'hex'),'review_state',s.review_state,'state',s.state,'metadata',s.metadata));
 END LOOP;
 IF NEW.stage='observado'AND old.id IS NOT NULL THEN
  IF lt_private.draft_ref_requests(NEW.source_refs)IS DISTINCT FROM lt_private.draft_ref_requests(old.source_refs)THEN RAISE EXCEPTION 'La devolución conserva las fuentes de la versión revisada' USING ERRCODE='23514';END IF;
  snapshots=old.source_refs;
 END IF;
 unchanged=old.id IS NOT NULL AND ROW(NEW.title,NEW.body,NEW.template_key,snapshots)IS NOT DISTINCT FROM ROW(old.title,old.body,old.template_key,old.source_refs);
 IF NEW.stage='en_revision'AND(old.id IS NULL OR old.stage NOT IN('borrador','observado')OR NOT unchanged)THEN RAISE EXCEPTION 'Guarde primero el borrador y envíe esa misma versión a revisión' USING ERRCODE='23514';END IF;
 IF NEW.stage IN('aprobado','observado')THEN
  IF NOT lawyer THEN RAISE EXCEPTION 'Solo un abogado puede aprobar o devolver un escrito' USING ERRCODE='42501';END IF;
  IF old.id IS NULL OR NOT unchanged OR(old.stage<>'en_revision'AND NOT(NEW.stage='observado'AND old.stage='aprobado'))THEN RAISE EXCEPTION 'La revisión debe conservar el contenido y las fuentes de la versión enviada' USING ERRCODE='23514';END IF;
  IF NEW.review_note IS NULL OR char_length(btrim(NEW.review_note))NOT BETWEEN 15 AND 2000 THEN RAISE EXCEPTION 'Registre una constancia de revisión de al menos quince caracteres' USING ERRCODE='23514';END IF;
  IF NEW.stage='aprobado'THEN
   IF NOT NEW.review_confirmed OR jsonb_array_length(snapshots)=0 OR NEW.body~*'\[COMPLETAR[^]]*\]'OR NEW.title~*'\[COMPLETAR[^]]*\]'THEN RAISE EXCEPTION 'Coteje el escrito, vincule fuentes y complete los campos antes de aprobar' USING ERRCODE='23514';END IF;
   IF EXISTS(SELECT 1 FROM regexp_matches(NEW.body,'\[(F[0-9]+)\]','g')AS cited(parts)WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snapshots)AS ref(value)WHERE ref.value->>'label'=cited.parts[1]))THEN RAISE EXCEPTION 'El texto cita una fuente que no está vinculada' USING ERRCODE='23514';END IF;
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
NOTIFY pgrst,'reload schema';
COMMIT;
