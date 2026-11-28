BEGIN;
CREATE FUNCTION public.lt18_list_marketing(p_stage text DEFAULT NULL,p_query text DEFAULT '',p_followup text DEFAULT 'todos',p_page integer DEFAULT 0)
RETURNS SETOF public.lt17_marketing_versions LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS(SELECT DISTINCT ON(intake_id)* FROM public.lt17_marketing_versions ORDER BY intake_id,revision DESC),
 clock AS(SELECT(current_timestamp AT TIME ZONE 'America/Bogota')::date AS today)
 SELECT l.* FROM latest l CROSS JOIN clock c WHERE(p_stage IS NULL OR stage=p_stage)
 AND strpos(lower(contact_name||' '||phone||' '||email||' '||source||' '||campaign||' '||summary),lower(left(coalesce(p_query,''),180)))>0
 AND(p_followup='todos'OR(stage NOT IN('contratado','descartado')AND CASE p_followup
 WHEN 'hoy' THEN follow_up_on=c.today WHEN 'vencidos' THEN follow_up_on<c.today WHEN 'sin_fecha' THEN follow_up_on IS NULL ELSE false END))
 ORDER BY received_on DESC,created_at DESC,intake_id LIMIT 51 OFFSET greatest(0,least(coalesce(p_page,0),10000))*50
$$;
REVOKE ALL ON FUNCTION public.lt18_list_marketing(text,text,text,integer)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt18_list_marketing(text,text,text,integer)TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
