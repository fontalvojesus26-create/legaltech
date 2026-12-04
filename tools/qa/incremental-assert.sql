CREATE TEMP TABLE qa_incremental_params AS SELECT
 '{"rule_version":"co-cgp-dias-colectiva-v1-20261102","calendar_version":"co-judicial-2026-2028-v1","base_on":"2026-07-10","days":1,"confirm_scope":true,"confirm_calendar":true,"title":"Actuación ficticia","court":"Despacho ficticio","basis":"Regla de control ficticia","trigger_note":"Constancia de ensayo","calendar_note":"Nota del ensayo incremental","closures":[]}'::jsonb AS p;

\if :phase_before
DO $$
BEGIN
 IF to_regclass('public.lt46_hearing_versions') IS NOT NULL
 OR to_regclass('lt_private.lt52_case_title_versions') IS NOT NULL
 OR EXISTS(SELECT 1 FROM lt_private.lt27_calendar_days WHERE calendar_version='co-judicial-2026-2028-v2')
 OR (SELECT lt_private.lt27_calculate_v1(p)->'result'->>'due_on' FROM qa_incremental_params) IS DISTINCT FROM '2026-07-13'
 THEN RAISE EXCEPTION 'El corte anterior no coincide'; END IF;
END $$;
\else
DO $$
DECLARE attempt jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.lt46_hearing_versions') AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('lt_private.lt50_deadline_rectifications') AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('lt_private.lt52_case_title_versions') AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname='lt49_private_object_match' AND NOT polpermissive)
 OR EXISTS(SELECT 1 FROM storage.buckets WHERE public)
 OR EXISTS(SELECT 1 FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR EXISTS(SELECT 1 FROM public.lt6_deadlines WHERE date_revision<>0)
 OR (SELECT count(*) FROM lt_private.lt27_calendar_days WHERE calendar_version='co-judicial-2026-2028-v2' AND label='Nuestra Señora del Rosario de Chiquinquirá')<>3
 THEN RAISE EXCEPTION 'Faltan invariantes esperadas del esquema actualizado'; END IF;
 SELECT p INTO attempt FROM qa_incremental_params;
 BEGIN
   PERFORM lt_private.lt27_calculate_v1(attempt);
   RAISE EXCEPTION 'No se rechazó el contrato de calendario anterior';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 IF lt_private.lt27_calculate_v1(jsonb_set(attempt,'{calendar_version}','"co-judicial-2026-2028-v2"'))->'result'->>'due_on' IS DISTINCT FROM '2026-07-14'
 THEN RAISE EXCEPTION 'El contrato vigente no excluyó el festivo esperado'; END IF;
 IF (SELECT due_on FROM public.lt6_deadlines WHERE id='a1000000-0000-4000-8000-000000000006') IS DISTINCT FROM '2026-07-13'::date
 THEN RAISE EXCEPTION 'El plazo histórico fue reescrito'; END IF;
END $$;
\endif
