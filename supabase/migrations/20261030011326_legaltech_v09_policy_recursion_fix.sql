BEGIN;
-- A private, identity-scoped lookup prevents the clients/cases policy cycle.
CREATE FUNCTION lt_private.can_open_client(p_client uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND lt_private.my_role()='abogado' AND EXISTS
 (SELECT 1 FROM public.lt6_clients c WHERE c.id=p_client AND c.firm_id=lt_private.my_firm()
 AND (c.created_by=auth.uid() OR c.intake_lawyer_id=auth.uid()))
$$;
REVOKE ALL ON FUNCTION lt_private.can_open_client(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.can_open_client(uuid) TO authenticated;
DROP POLICY lt6_cases_insert ON public.lt6_cases;
CREATE POLICY lt6_cases_insert ON public.lt6_cases FOR INSERT TO authenticated
WITH CHECK (firm_id=(select lt_private.my_firm()) AND owner_id=(select auth.uid())
 AND (select lt_private.my_role())='abogado' AND lt_private.can_open_client(client_id));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['lt6_firms','lt6_staff','lt6_clients','lt6_cases','lt6_members','lt6_deadlines','lt6_documents','lt7_events'] LOOP
 EXECUTE format('DROP POLICY lt9_require_mfa ON public.%I',t);
 EXECUTE format('CREATE POLICY lt9_require_mfa ON public.%I AS RESTRICTIVE TO authenticated USING ((select (auth.jwt()->>''aal'')=''aal2'' AND coalesce(auth.jwt()->>''is_anonymous'',''false'')=''false'')) WITH CHECK ((select (auth.jwt()->>''aal'')=''aal2'' AND coalesce(auth.jwt()->>''is_anonymous'',''false'')=''false''))',t);
 END LOOP;
END $$;
CREATE POLICY lt9_audit_no_client_access ON lt_private.lt6_audit_events TO authenticated USING (false) WITH CHECK (false);
NOTIFY pgrst,'reload schema';
COMMIT;
