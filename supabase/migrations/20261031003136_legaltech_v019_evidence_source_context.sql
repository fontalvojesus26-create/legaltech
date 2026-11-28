BEGIN;
-- All sources run with the requesting user's RLS; no copied corpus or elevated identity.
CREATE OR REPLACE FUNCTION lt_private.case_evidence(p_case uuid)
RETURNS TABLE(kind text,source_id uuid,title text,locator text,body text,source_on date,recorded_at timestamptz,state text,review_state text,metadata jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH authorized_case AS(SELECT * FROM public.lt6_cases WHERE id=p_case),
 versions AS(SELECT DISTINCT ON(v.group_id)v.* FROM public.lt16_document_versions v JOIN authorized_case c ON c.id=v.case_id ORDER BY v.group_id,v.revision DESC),
 runs AS(SELECT r.* FROM public.lt16_text_runs r JOIN versions v ON v.id=r.version_id AND v.sha256=r.sha256
 WHERE NOT EXISTS(SELECT 1 FROM public.lt16_text_runs n WHERE n.version_id=r.version_id AND n.sha256=r.sha256
 AND(n.created_at,n.id)>(r.created_at,r.id)AND int4range(n.first_page,n.last_page,'[]')&&int4range(r.first_page,r.last_page,'[]'))),
 tasks AS(SELECT DISTINCT ON(t.task_id)t.* FROM public.lt14_task_versions t JOIN authorized_case c ON c.id=t.case_id ORDER BY t.task_id,t.revision DESC),
 requests AS(SELECT DISTINCT ON(r.request_id)r.* FROM public.lt16_document_requests r JOIN authorized_case c ON c.id=r.case_id ORDER BY r.request_id,r.revision DESC),
 reviews AS(SELECT DISTINCT ON(r.judgment_id)r.* FROM public.lt12_judgment_reviews r JOIN authorized_case c ON c.id=r.case_id ORDER BY r.judgment_id,r.created_at DESC,r.id DESC),
 sheets AS(SELECT DISTINCT ON(s.judgment_id)s.* FROM public.lt13_decision_sheets s JOIN authorized_case c ON c.id=s.case_id ORDER BY s.judgment_id,s.created_at DESC,s.id DESC)
 SELECT 'expediente',c.id,c.title,'Registro del expediente',
 'Título: '||c.title||E'\nEspecialidad registrada: '||c.specialty||E'\nEstado registrado: '||c.status,
 NULL::date,c.created_at,c.status,'registro',jsonb_build_object('case_id',c.id)FROM authorized_case c
 UNION ALL
 SELECT 'documento',v.id,v.title,'Versión '||v.revision,
 'Archivo registrado: '||v.title||E'\nProcedencia registrada: '||v.origin_note,NULL,v.created_at,
 CASE WHEN EXISTS(SELECT 1 FROM runs r WHERE r.version_id=v.id)OR EXISTS(SELECT 1 FROM public.lt11_judgments j WHERE j.id=v.judgment_id AND j.sha256=v.sha256 AND length(btrim(j.content_text))>0)THEN 'con_texto'ELSE 'sin_texto'END,
 'pendiente',jsonb_build_object('case_id',v.case_id,'version_id',v.id,'classification',v.classification,'sha256',v.sha256,'file_id',v.file_id,'judgment_id',v.judgment_id)||coalesce((SELECT jsonb_build_object('match_status',j.match_status,'document_kind',j.document_kind,'storage_status',j.storage_status)FROM public.lt11_judgments j WHERE j.id=v.judgment_id),'{}'::jsonb)
 FROM versions v
 UNION ALL
 SELECT 'texto',r.id,v.title,'Versión '||v.revision||' · páginas '||r.first_page||'–'||r.last_page||' de '||r.total_pages,
 r.content_text,NULL,r.created_at,r.method,'pendiente',
 jsonb_build_object('case_id',r.case_id,'version_id',v.id,'classification',r.classification,'sha256',r.sha256,'first_page',r.first_page,'last_page',r.last_page,'total_pages',r.total_pages,'file_id',v.file_id,'judgment_id',v.judgment_id)||coalesce((SELECT jsonb_build_object('match_status',j.match_status,'document_kind',j.document_kind,'storage_status',j.storage_status)FROM public.lt11_judgments j WHERE j.id=v.judgment_id),'{}'::jsonb)
 FROM runs r JOIN versions v ON v.id=r.version_id
 UNION ALL
 SELECT 'texto_importado',v.id,v.title,'Versión '||v.revision||' · texto importado del documento; sin localización por página',
 j.content_text,NULL,v.created_at,'texto_importado','pendiente',
 jsonb_build_object('case_id',v.case_id,'version_id',v.id,'classification',v.classification,'sha256',v.sha256,'judgment_id',j.id,'total_pages',j.page_count,'match_status',j.match_status,'document_kind',j.document_kind,'storage_status',j.storage_status)
 FROM versions v JOIN public.lt11_judgments j ON j.id=v.judgment_id AND j.case_id=v.case_id AND j.sha256=v.sha256
 WHERE length(btrim(j.content_text))>0 AND NOT EXISTS(SELECT 1 FROM runs r WHERE r.version_id=v.id)
 UNION ALL
 SELECT 'actuacion',e.id,initcap(e.kind),'Actuación registrada · '||e.event_on,e.summary,e.event_on,e.created_at,e.kind,'registro',jsonb_build_object('case_id',e.case_id,'classification',e.classification)
 FROM public.lt7_events e JOIN authorized_case c ON c.id=e.case_id
 UNION ALL
 SELECT 'termino',d.id,d.title,'Término registrado · '||d.due_on,
 'Referencia registrada: '||d.rule_reference||E'\nNota de cómputo: '||coalesce(d.computation_note,'')||E'\nConstancia de cierre: '||coalesce(d.completion_note,''),
 d.due_on,d.created_at,CASE WHEN d.completed_at IS NOT NULL THEN 'cumplido'ELSE 'pendiente'END,
 CASE WHEN d.reviewed_at IS NOT NULL THEN 'revisado'ELSE 'pendiente'END,jsonb_build_object('case_id',d.case_id,'reviewed_at',d.reviewed_at,'completed_at',d.completed_at)
 FROM public.lt6_deadlines d JOIN authorized_case c ON c.id=d.case_id
 UNION ALL
 SELECT 'tarea',t.id,t.title,'Tarea · versión '||t.revision,t.description||E'\nConstancia: '||t.change_note,t.due_on,t.created_at,t.status,'registro',
 jsonb_build_object('case_id',t.case_id,'task_id',t.task_id,'classification',t.classification,'priority',t.priority,'assignee_id',t.assignee_id)FROM tasks t
 UNION ALL
 SELECT 'faltante',r.id,r.title,'Faltante · versión '||r.revision,r.note,NULL,r.created_at,r.state,'registro',
 jsonb_build_object('case_id',r.case_id,'request_id',r.request_id,'classification',r.classification)FROM requests r
 UNION ALL
 SELECT 'ficha',s.id,'Ficha de decisión · '||s.court,s.locator,
 'Resultado registrado: '||s.outcome||E'\nDecisión registrada: '||s.ruling||E'\nConstancia: '||s.note,s.decision_date,s.created_at,'ficha',
 CASE WHEN r.id=s.review_id AND r.state='cotejada'AND r.expected_sha256=j.sha256 AND s.expected_sha256=j.sha256 THEN 'revisado'ELSE 'desactualizado'END,
 jsonb_build_object('case_id',s.case_id,'judgment_id',s.judgment_id,'review_id',s.review_id)FROM sheets s
 JOIN public.lt11_judgments j ON j.id=s.judgment_id LEFT JOIN reviews r ON r.judgment_id=s.judgment_id
 UNION ALL
 SELECT 'cita',c.id,c.citation_snapshot->>'title',c.citation_snapshot->>'locator',c.citation_snapshot->>'excerpt',
 NULL,c.created_at,'cita',CASE WHEN s.revision=c.source_revision AND s.status='revisada'AND s.reviewed_at=(c.citation_snapshot->>'reviewed_at')::timestamptz THEN 'revisado'ELSE 'desactualizado'END,
 jsonb_build_object('case_id',c.case_id,'source_id',c.source_id,'official_url',c.citation_snapshot->>'official_url','authority',c.citation_snapshot->>'authority')
 FROM public.lt10_case_citations c JOIN authorized_case a ON a.id=c.case_id JOIN public.lt10_sources s ON s.id=c.source_id;
$$;
REVOKE ALL ON FUNCTION lt_private.case_evidence(uuid)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.case_evidence(uuid)TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
