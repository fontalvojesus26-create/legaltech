-- 777 LEGALTECH v0.46 · Resumen diario por correo (Resend)
-- El correo sale por un proveedor externo, así que solo lleva CONTEO de pendientes
-- y una invitación a entrar al portal: nunca títulos de procesos, partes ni fechas
-- concretas. El detalle sigue exigiendo las dos capas y MFA.
BEGIN;

CREATE TABLE lt_private.lt47_digest_key(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),secret_id uuid NOT NULL
);
INSERT INTO lt_private.lt47_digest_key(singleton,secret_id)
SELECT true,vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'777-legaltech-email-digest-v1','Llave del despacho diario de resúmenes por correo');

CREATE TABLE lt_private.lt47_digest_log(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL,user_id uuid NOT NULL,sent_on date NOT NULL,
 counts jsonb NOT NULL,status text NOT NULL CHECK(status IN('reservado','enviado','fallido')),
 provider_id text CHECK(provider_id IS NULL OR provider_id~'^[A-Za-z0-9_-]{1,100}$'),error_code text CHECK(error_code IS NULL OR error_code~'^[a-z_]{1,40}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id,sent_on),FOREIGN KEY(firm_id,user_id)REFERENCES public.lt6_staff(firm_id,user_id)
);
DO $$DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['lt47_digest_key','lt47_digest_log']LOOP
 EXECUTE format('ALTER TABLE lt_private.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('REVOKE ALL ON lt_private.%I FROM PUBLIC,anon,authenticated,service_role',tab);
 EXECUTE format('CREATE POLICY lt47_default_deny ON lt_private.%I TO authenticated USING(false)WITH CHECK(false)',tab);
END LOOP;END $$;

-- Conteos por persona activa. Términos: procesos de los que es responsable.
-- Tareas: asignadas a la persona. Judicial: seguimientos que configuró.
CREATE FUNCTION lt_private.lt47_counts(p_today date)
RETURNS TABLE(firm_id uuid,user_id uuid,email text,display_name text,counts jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH people AS(
  SELECT s.firm_id,s.user_id,u.email::text email,s.display_name,coalesce(p.lead_days,7)lead
  FROM public.lt6_staff s JOIN auth.users u ON u.id=s.user_id LEFT JOIN lt_private.lt28_preferences p ON p.user_id=s.user_id AND p.firm_id=s.firm_id
  WHERE s.active AND s.role IN('abogado','auxiliar','secretaria')AND u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL AND u.banned_until IS NULL
 ),
 latest_tasks AS(SELECT DISTINCT ON(t.task_id)t.* FROM public.lt14_task_versions t ORDER BY t.task_id,t.revision DESC)
 SELECT p.firm_id,p.user_id,p.email,p.display_name,jsonb_build_object(
  'terminos_vencidos',(SELECT count(*)FROM public.lt6_deadlines d JOIN public.lt6_cases c ON c.id=d.case_id AND c.firm_id=d.firm_id
    WHERE c.firm_id=p.firm_id AND c.owner_id=p.user_id AND c.retired_at IS NULL AND d.completed_at IS NULL AND d.due_on<p_today),
  'terminos_hoy',(SELECT count(*)FROM public.lt6_deadlines d JOIN public.lt6_cases c ON c.id=d.case_id AND c.firm_id=d.firm_id
    WHERE c.firm_id=p.firm_id AND c.owner_id=p.user_id AND c.retired_at IS NULL AND d.completed_at IS NULL AND d.due_on=p_today),
  'terminos_proximos',(SELECT count(*)FROM public.lt6_deadlines d JOIN public.lt6_cases c ON c.id=d.case_id AND c.firm_id=d.firm_id
    WHERE c.firm_id=p.firm_id AND c.owner_id=p.user_id AND c.retired_at IS NULL AND d.completed_at IS NULL AND d.due_on>p_today AND d.due_on<=p_today+p.lead),
  'terminos_sin_revisar',(SELECT count(*)FROM public.lt6_deadlines d JOIN public.lt6_cases c ON c.id=d.case_id AND c.firm_id=d.firm_id
    WHERE c.firm_id=p.firm_id AND c.owner_id=p.user_id AND c.retired_at IS NULL AND d.completed_at IS NULL AND d.reviewed_at IS NULL),
  'tareas',(SELECT count(*)FROM latest_tasks t WHERE t.firm_id=p.firm_id AND t.assignee_id=p.user_id AND t.status IN('pendiente','en_curso')AND t.due_on<=p_today+p.lead),
  'judicial_por_cotejar',(SELECT count(*)FROM lt_private.lt25_changes ch JOIN lt_private.lt25_watches w ON w.id=ch.watch_id
    WHERE w.firm_id=p.firm_id AND w.configured_by=p.user_id AND ch.review_state='pendiente'),
  'dias_aviso',p.lead)
 FROM people p
$$;
REVOKE ALL ON FUNCTION lt_private.lt47_counts(date)FROM PUBLIC,anon,authenticated,service_role;

-- Solo el servidor (service_role) y solo con la llave guardada en Vault.
CREATE FUNCTION lt_private.lt47_worker(p_action text,p_data jsonb)RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;today date=(statement_timestamp()AT TIME ZONE 'America/Bogota')::date;rows jsonb;l lt_private.lt47_digest_log;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role'THEN RAISE EXCEPTION 'Solo servidor' USING ERRCODE='42501';END IF;
 SELECT v.decrypted_secret INTO k FROM vault.decrypted_secrets v JOIN lt_private.lt47_digest_key t ON t.secret_id=v.id WHERE t.singleton;
 IF k IS NULL OR coalesce(p_data->>'key','')!~'^[a-f0-9]{64}$'
  OR extensions.digest(k,'sha256')<>extensions.digest(p_data->>'key','sha256')THEN RAISE EXCEPTION 'Llave inválida' USING ERRCODE='42501';END IF;
 IF p_action='claim'THEN
  -- Reserva una fila por persona y día: un reintento no duplica el correo.
  WITH due AS(
   SELECT c.* FROM lt_private.lt47_counts(today)c
   WHERE (c.counts->>'terminos_vencidos')::int+(c.counts->>'terminos_hoy')::int+(c.counts->>'terminos_proximos')::int
    +(c.counts->>'terminos_sin_revisar')::int+(c.counts->>'tareas')::int+(c.counts->>'judicial_por_cotejar')::int>0
  ),ins AS(
   INSERT INTO lt_private.lt47_digest_log(firm_id,user_id,sent_on,counts,status)
   SELECT due.firm_id,due.user_id,today,due.counts,'reservado'FROM due ON CONFLICT(user_id,sent_on)DO NOTHING RETURNING id,user_id
  )SELECT coalesce(jsonb_agg(jsonb_build_object('log_id',ins.id,'email',due.email,'name',due.display_name,'counts',due.counts)),'[]')INTO rows
  FROM ins JOIN due ON due.user_id=ins.user_id;
  RETURN jsonb_build_object('day',today,'items',rows);
 ELSIF p_action='record'THEN
  IF coalesce(p_data->>'status','')NOT IN('enviado','fallido')THEN RAISE EXCEPTION 'Estado inválido' USING ERRCODE='22023';END IF;
  UPDATE lt_private.lt47_digest_log SET status=p_data->>'status',provider_id=nullif(p_data->>'provider_id',''),error_code=nullif(p_data->>'error_code',''),updated_at=clock_timestamp()
  WHERE id=(p_data->>'log_id')::uuid AND status='reservado'RETURNING * INTO l;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Envío no disponible' USING ERRCODE='42501';END IF;
  -- Un fallo libera el día para que el siguiente despacho pueda reintentar.
  IF l.status='fallido'THEN DELETE FROM lt_private.lt47_digest_log WHERE id=l.id;END IF;
  RETURN jsonb_build_object('recorded',true);
 END IF;
 RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
END $$;
CREATE FUNCTION public.lt47_worker(p_action text,p_data jsonb)RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $$SELECT lt_private.lt47_worker(p_action,p_data)$$;
REVOKE ALL ON FUNCTION lt_private.lt47_worker(text,jsonb),public.lt47_worker(text,jsonb)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.lt47_worker(text,jsonb),public.lt47_worker(text,jsonb)TO service_role;

-- Despacho diario desde pg_cron. La llave viaja en el cuerpo, nunca en la URL.
CREATE FUNCTION lt_private.lt47_dispatch()RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;netid bigint;
BEGIN
 SELECT v.decrypted_secret INTO k FROM vault.decrypted_secrets v JOIN lt_private.lt47_digest_key t ON t.secret_id=v.id WHERE t.singleton;
 SELECT net.http_post(url:='https://wwiyzwsgtwctuyxgjyjj.supabase.co/functions/v1/lt47-email-digest',body:=jsonb_build_object('key',k),
  headers:='{"Content-Type":"application/json"}'::jsonb,timeout_milliseconds:=60000)INTO netid;
 RETURN netid;
END $$;
REVOKE ALL ON FUNCTION lt_private.lt47_dispatch()FROM PUBLIC,anon,authenticated,service_role;

-- 12:00 UTC = 7:00 a. m. en Bogotá.
SELECT cron.schedule('777-legaltech-email-digest','0 12 * * *',$$SELECT lt_private.lt47_dispatch()$$);
COMMIT;
