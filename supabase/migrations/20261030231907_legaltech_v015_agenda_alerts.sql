BEGIN;
CREATE FUNCTION lt_private.agenda_events()
RETURNS TABLE(kind text,source_id uuid,case_id uuid,title text,due_on date,assignee_id uuid,unreviewed boolean,priority text,revision integer,rule_reference text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS(SELECT DISTINCT ON(t.task_id)t.* FROM public.lt14_task_versions t ORDER BY t.task_id,t.revision DESC)
 SELECT 'tarea',t.task_id,t.case_id,t.title,t.due_on,t.assignee_id,false,t.priority,t.revision,NULL::text FROM latest t WHERE t.status IN('pendiente','en_curso')
 UNION ALL
 SELECT 'termino',d.id,d.case_id,d.title,d.due_on,c.owner_id,d.reviewed_at IS NULL,'normal',NULL::integer,d.rule_reference
 FROM public.lt6_deadlines d JOIN public.lt6_cases c ON c.id=d.case_id WHERE d.completed_at IS NULL;
$$;
REVOKE ALL ON FUNCTION lt_private.agenda_events() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.agenda_events() TO authenticated;
CREATE FUNCTION public.lt15_agenda_summary(p_from date,p_to date,p_case uuid DEFAULT NULL,p_mine boolean DEFAULT true,p_kind text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH filtered AS(SELECT * FROM lt_private.agenda_events()e WHERE (p_case IS NULL OR e.case_id=p_case) AND (NOT coalesce(p_mine,true) OR e.assignee_id=(select auth.uid()))AND(p_kind IS NULL OR e.kind=p_kind)),
 clock AS(SELECT (now() AT TIME ZONE 'America/Bogota')::date AS today),
 daily AS(SELECT due_on AS day,count(*)AS total,count(*)FILTER(WHERE kind='tarea')AS tasks,count(*)FILTER(WHERE kind='termino')AS deadlines FROM filtered WHERE due_on BETWEEN p_from AND p_to GROUP BY due_on)
 SELECT jsonb_build_object('today',(SELECT today FROM clock),'overdue',count(*)FILTER(WHERE due_on<(SELECT today FROM clock)),
 'today_count',count(*)FILTER(WHERE due_on=(SELECT today FROM clock)),
 'soon',count(*)FILTER(WHERE due_on>=(SELECT today FROM clock)AND due_on<(SELECT today+7 FROM clock)),
 'unreviewed',count(*)FILTER(WHERE unreviewed),'undated',count(*)FILTER(WHERE due_on IS NULL),
 'alerts',count(*)FILTER(WHERE due_on<(SELECT today+7 FROM clock) OR unreviewed),
 'days',coalesce((SELECT jsonb_agg(to_jsonb(daily)ORDER BY day)FROM daily),'[]'::jsonb))FROM filtered;
$$;
CREATE FUNCTION public.lt15_agenda_list(p_from date,p_to date,p_case uuid DEFAULT NULL,p_mine boolean DEFAULT true,p_kind text DEFAULT NULL,p_scope text DEFAULT 'range',p_page integer DEFAULT 0)
RETURNS TABLE(kind text,source_id uuid,case_id uuid,title text,due_on date,assignee_id uuid,unreviewed boolean,priority text,revision integer,rule_reference text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH clock AS(SELECT (now() AT TIME ZONE 'America/Bogota')::date AS today)
 SELECT e.* FROM lt_private.agenda_events()e CROSS JOIN clock c
 WHERE(p_case IS NULL OR e.case_id=p_case)AND(NOT coalesce(p_mine,true)OR e.assignee_id=(select auth.uid()))AND(p_kind IS NULL OR e.kind=p_kind)
 AND CASE p_scope WHEN 'range' THEN e.due_on BETWEEN p_from AND p_to WHEN 'overdue' THEN e.due_on<c.today WHEN 'today' THEN e.due_on=c.today
 WHEN 'soon' THEN e.due_on>=c.today AND e.due_on<c.today+7 WHEN 'unreviewed' THEN e.unreviewed WHEN 'undated' THEN e.due_on IS NULL
 WHEN 'alerts' THEN e.due_on<c.today+7 OR e.unreviewed ELSE false END
 ORDER BY e.due_on ASC NULLS LAST,e.kind,e.source_id LIMIT 51 OFFSET greatest(0,least(coalesce(p_page,0),10000))*50;
$$;
REVOKE ALL ON FUNCTION public.lt15_agenda_summary(date,date,uuid,boolean,text),public.lt15_agenda_list(date,date,uuid,boolean,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt15_agenda_summary(date,date,uuid,boolean,text),public.lt15_agenda_list(date,date,uuid,boolean,text,text,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
