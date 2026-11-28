BEGIN;
ALTER TABLE public.lt6_staff DROP CONSTRAINT lt6_staff_role_check;
ALTER TABLE public.lt6_staff ADD CONSTRAINT lt6_staff_role_check CHECK(role IN('abogado','auxiliar','secretaria','marketing'));

-- Privileges are server-managed. Neither staff nor user metadata can grant them.
CREATE TABLE lt_private.lt17_access_grants(
 user_id uuid PRIMARY KEY,firm_id uuid NOT NULL,access_role text NOT NULL CHECK(access_role IN('administrador','marketing')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(firm_id,user_id)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE UNIQUE INDEX lt17_one_marketer_per_firm ON lt_private.lt17_access_grants(firm_id)WHERE access_role='marketing';
ALTER TABLE lt_private.lt17_access_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON lt_private.lt17_access_grants FROM PUBLIC,anon,authenticated;
CREATE POLICY lt17_no_client_grants ON lt_private.lt17_access_grants TO authenticated USING(false)WITH CHECK(false);
CREATE FUNCTION lt_private.is_admin()RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid()IS NOT NULL AND lt_private.my_role()='abogado' AND EXISTS(
 SELECT 1 FROM lt_private.lt17_access_grants g WHERE g.user_id=auth.uid()AND g.firm_id=lt_private.my_firm()AND g.access_role='administrador')
$$;
CREATE FUNCTION lt_private.can_access_marketing()RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid()IS NOT NULL AND (lt_private.is_admin()OR(lt_private.my_role()='marketing'AND EXISTS(
 SELECT 1 FROM lt_private.lt17_access_grants g WHERE g.user_id=auth.uid()AND g.firm_id=lt_private.my_firm()AND g.access_role='marketing')))
$$;
REVOKE ALL ON FUNCTION lt_private.is_admin(),lt_private.can_access_marketing() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.is_admin(),lt_private.can_access_marketing() TO authenticated;
CREATE FUNCTION public.lt17_access_profile()RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('is_admin',lt_private.is_admin(),'marketing',lt_private.can_access_marketing())
$$;
REVOKE ALL ON FUNCTION public.lt17_access_profile() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt17_access_profile() TO authenticated;

-- Marketing cannot acquire legal access even if an old/incorrect membership exists.
CREATE OR REPLACE FUNCTION lt_private.is_member(p_case uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid()IS NOT NULL AND lt_private.my_role()IN('abogado','auxiliar','secretaria')AND EXISTS(
 SELECT 1 FROM public.lt6_cases c WHERE c.id=p_case AND c.firm_id=lt_private.my_firm()AND(
 lt_private.is_admin()OR c.owner_id=auth.uid()OR EXISTS(SELECT 1 FROM public.lt6_members m WHERE m.case_id=c.id AND m.firm_id=c.firm_id AND m.user_id=auth.uid())))
$$;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['lt6_firms','lt6_staff','lt6_clients','lt6_cases','lt6_members','lt6_deadlines','lt6_documents','lt7_events','lt10_sources','lt10_case_citations','lt11_import_batches','lt11_case_registry','lt11_source_rows','lt11_judgments','lt12_judgment_reviews','lt13_decision_sheets','lt14_task_versions','lt16_document_versions','lt16_document_requests','lt16_text_runs']LOOP
  IF t='lt6_staff'THEN
   EXECUTE format('CREATE POLICY lt17_marketing_self ON public.%I AS RESTRICTIVE TO authenticated USING((select lt_private.my_role())<>''marketing''OR user_id=(select auth.uid()))WITH CHECK((select lt_private.my_role())<>''marketing''OR user_id=(select auth.uid()))',t);
  ELSE
   EXECUTE format('CREATE POLICY lt17_legal_only ON public.%I AS RESTRICTIVE TO authenticated USING((select lt_private.my_role())IN(''abogado'',''auxiliar'',''secretaria''))WITH CHECK((select lt_private.my_role())IN(''abogado'',''auxiliar'',''secretaria''))',t);
  END IF;
  EXECUTE format('CREATE POLICY lt17_admin_read ON public.%I FOR SELECT TO authenticated USING((select lt_private.is_admin())AND %I=(select lt_private.my_firm()))',t,CASE WHEN t='lt6_firms'THEN 'id'ELSE 'firm_id'END);
 END LOOP;
END $$;
CREATE POLICY lt17_legal_storage_only ON storage.objects AS RESTRICTIVE TO authenticated
 USING(bucket_id NOT IN('777-legaltech-v06','777-legaltech-sentencias')OR(select lt_private.my_role())IN('abogado','auxiliar','secretaria'))
 WITH CHECK(bucket_id NOT IN('777-legaltech-v06','777-legaltech-sentencias')OR(select lt_private.my_role())IN('abogado','auxiliar','secretaria'));

-- An intake stays private: no automatic copy into shared clients, cases or tasks.
CREATE TABLE public.lt17_marketing_versions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),intake_id uuid NOT NULL DEFAULT gen_random_uuid(),revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 previous_id uuid REFERENCES public.lt17_marketing_versions(id),firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 contact_name text NOT NULL CHECK(char_length(btrim(contact_name))BETWEEN 2 AND 180),
 phone text NOT NULL DEFAULT '' CHECK(char_length(phone)<=60),email text NOT NULL DEFAULT '' CHECK(char_length(email)<=254),
 source text NOT NULL CHECK(char_length(btrim(source))BETWEEN 2 AND 80),campaign text NOT NULL DEFAULT '' CHECK(char_length(campaign)<=180),
 received_on date NOT NULL,stage text NOT NULL DEFAULT 'nuevo' CHECK(stage IN('nuevo','contactado','evaluacion','contratado','descartado')),
 follow_up_on date,summary text NOT NULL CHECK(char_length(btrim(summary))BETWEEN 5 AND 3000),
 change_note text NOT NULL CHECK(char_length(btrim(change_note))BETWEEN 5 AND 1500),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(intake_id,revision),UNIQUE(previous_id),CHECK(btrim(phone)<>''OR btrim(email)<>''),
 FOREIGN KEY(firm_id,created_by)REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt17_marketing_firm ON public.lt17_marketing_versions(firm_id,intake_id,revision DESC);
CREATE INDEX lt17_marketing_creator ON public.lt17_marketing_versions(firm_id,created_by);
ALTER TABLE public.lt17_marketing_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt17_marketing_versions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.lt17_marketing_versions TO authenticated;
CREATE POLICY lt17_marketing_read ON public.lt17_marketing_versions FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm())AND(select lt_private.can_access_marketing()));
CREATE POLICY lt17_marketing_append ON public.lt17_marketing_versions FOR INSERT TO authenticated
 WITH CHECK(firm_id=(select lt_private.my_firm())AND created_by=(select auth.uid())AND(select lt_private.can_access_marketing()));
CREATE POLICY lt17_marketing_mfa ON public.lt17_marketing_versions AS RESTRICTIVE TO authenticated
 USING((select auth.jwt()->>'aal')='aal2'AND(select coalesce(auth.jwt()->>'is_anonymous','false'))='false')
 WITH CHECK((select auth.jwt()->>'aal')='aal2'AND(select coalesce(auth.jwt()->>'is_anonymous','false'))='false');
CREATE FUNCTION lt_private.prepare_marketing_version()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE old public.lt17_marketing_versions;BEGIN
 IF NOT lt_private.can_access_marketing()THEN RAISE EXCEPTION 'Acceso privado de Marketing no autorizado' USING ERRCODE='42501';END IF;
 IF NEW.firm_id IS NOT NULL AND NEW.firm_id<>lt_private.my_firm()THEN RAISE EXCEPTION 'Firma no autorizada' USING ERRCODE='42501';END IF;
 IF NEW.created_by IS NOT NULL AND NEW.created_by<>auth.uid()THEN RAISE EXCEPTION 'Autor no autorizado' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.intake_id::text,17));
 SELECT * INTO old FROM public.lt17_marketing_versions WHERE intake_id=NEW.intake_id ORDER BY revision DESC LIMIT 1;
 IF old.id IS NULL THEN
  IF NEW.previous_id IS NOT NULL OR NEW.stage<>'nuevo'THEN RAISE EXCEPTION 'El registro debe iniciar nuevo, sin versión anterior' USING ERRCODE='23514';END IF;
  NEW.revision=1;
 ELSE
  IF NEW.previous_id IS DISTINCT FROM old.id THEN RAISE EXCEPTION 'El caso cambió; actualice antes de guardar' USING ERRCODE='40001';END IF;
  NEW.revision=old.revision+1;
 END IF;
 NEW.id=gen_random_uuid();NEW.firm_id=lt_private.my_firm();NEW.created_by=auth.uid();NEW.created_at=clock_timestamp();
 NEW.contact_name=btrim(NEW.contact_name);NEW.phone=btrim(NEW.phone);NEW.email=btrim(NEW.email);NEW.source=btrim(NEW.source);NEW.campaign=btrim(NEW.campaign);NEW.summary=btrim(NEW.summary);NEW.change_note=btrim(NEW.change_note);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.prepare_marketing_version()FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt17_prepare BEFORE INSERT ON public.lt17_marketing_versions FOR EACH ROW EXECUTE FUNCTION lt_private.prepare_marketing_version();
CREATE TRIGGER lt17_audit AFTER INSERT ON public.lt17_marketing_versions FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
CREATE FUNCTION public.lt17_list_marketing(p_stage text DEFAULT NULL,p_query text DEFAULT '',p_page integer DEFAULT 0)
RETURNS SETOF public.lt17_marketing_versions LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH latest AS(SELECT DISTINCT ON(intake_id)* FROM public.lt17_marketing_versions ORDER BY intake_id,revision DESC)
 SELECT * FROM latest WHERE(p_stage IS NULL OR stage=p_stage)AND strpos(lower(contact_name||' '||phone||' '||email||' '||source||' '||campaign||' '||summary),lower(left(coalesce(p_query,''),180)))>0
 ORDER BY received_on DESC,created_at DESC,intake_id LIMIT 51 OFFSET greatest(0,least(coalesce(p_page,0),10000))*50
$$;
REVOKE ALL ON FUNCTION public.lt17_list_marketing(text,text,integer)FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt17_list_marketing(text,text,integer)TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
