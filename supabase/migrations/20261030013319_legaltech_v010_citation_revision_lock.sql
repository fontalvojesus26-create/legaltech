BEGIN;
-- Lock the exact revision the lawyer saw before freezing a case citation.
CREATE FUNCTION public.lt10_link_source(p_case uuid,p_source uuid,p_revision integer)
RETURNS SETOF public.lt10_case_citations LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s public.lt10_sources;
BEGIN
 IF lt_private.my_role() IS DISTINCT FROM 'abogado' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'La vinculacion exige abogado'; END IF;
 SELECT * INTO s FROM public.lt10_sources WHERE id=p_source FOR SHARE;
 IF NOT FOUND OR p_revision IS NULL OR s.revision<>p_revision THEN RAISE EXCEPTION 'La ficha cambio. Actualice antes de vincular'; END IF;
 RETURN QUERY INSERT INTO public.lt10_case_citations(firm_id,case_id,source_id,created_by)
 VALUES(s.firm_id,p_case,p_source,auth.uid()) RETURNING *;
END $$;
REVOKE ALL ON FUNCTION public.lt10_link_source(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt10_link_source(uuid,uuid,integer) TO authenticated;
ALTER TABLE public.lt10_sources ADD CONSTRAINT lt10_review_note_present
 CHECK(status='pendiente' OR review_note IS NOT NULL);
NOTIFY pgrst,'reload schema';
COMMIT;
