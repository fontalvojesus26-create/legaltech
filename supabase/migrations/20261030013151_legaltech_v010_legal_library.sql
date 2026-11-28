BEGIN;
-- Public institutional links are validated independently in SQL and the client.
CREATE FUNCTION lt_private.valid_legal_url(a text,u text) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT u IS NOT NULL AND char_length(u) BETWEEN 12 AND 1200
 AND u !~ '[[:space:]]' AND position(chr(92) in u)=0 AND
 CASE a
 WHEN 'corte_constitucional' THEN u ~* '^https://([a-z0-9-]+\.)*corteconstitucional\.gov\.co(/[^[:space:]]*)?$'
 WHEN 'consejo_estado' THEN u ~* '^https://([a-z0-9-]+\.)*(consejodeestado|ramajudicial)\.gov\.co(/[^[:space:]]*)?$'
 WHEN 'corte_suprema' THEN u ~* '^https://([a-z0-9-]+\.)*(cortesuprema|ramajudicial)\.gov\.co(/[^[:space:]]*)?$'
 WHEN 'legislacion' THEN u ~* '^https://([a-z0-9-]+\.)*(funcionpublica|suin-juriscol|secretariasenado|mintic)\.gov\.co(/[^[:space:]]*)?$'
 WHEN 'procuraduria' THEN u ~* '^https://([a-z0-9-]+\.)*procuraduria\.gov\.co(/[^[:space:]]*)?$'
 ELSE false END
$$;
REVOKE ALL ON FUNCTION lt_private.valid_legal_url(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION lt_private.valid_legal_url(text,text) TO authenticated;

CREATE TABLE public.lt10_sources (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 kind text NOT NULL CHECK(kind IN ('sentencia','auto','ley','decreto','concepto','otra')),
 authority text NOT NULL CHECK(authority IN ('corte_constitucional','consejo_estado','corte_suprema','legislacion','procuraduria')),
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 3 AND 250),
 identifier text NOT NULL CHECK(char_length(btrim(identifier)) BETWEEN 2 AND 120),
 docket text NOT NULL DEFAULT '' CHECK(char_length(docket)<=150),
 decision_date date,
 topics text NOT NULL CHECK(char_length(btrim(topics)) BETWEEN 2 AND 400),
 summary text NOT NULL CHECK(char_length(btrim(summary)) BETWEEN 5 AND 1500),
 official_url text NOT NULL CHECK(lt_private.valid_legal_url(authority,official_url)),
 locator text NOT NULL DEFAULT '' CHECK(char_length(locator)<=180),
 excerpt text NOT NULL DEFAULT '' CHECK(char_length(excerpt)<=2500),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','revisada','observada')),
 review_note text,
 reviewed_by uuid,
 reviewed_at timestamptz,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 search_vector tsvector GENERATED ALWAYS AS (to_tsvector('spanish'::regconfig,title||' '||identifier||' '||docket||' '||topics||' '||summary||' '||excerpt)) STORED,
 UNIQUE(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id),
 FOREIGN KEY(firm_id,reviewed_by) REFERENCES public.lt6_staff(firm_id,user_id),
 CHECK(kind NOT IN ('sentencia','auto') OR decision_date IS NOT NULL),
 CHECK((btrim(locator)='' AND btrim(excerpt)='') OR (char_length(btrim(locator))>=2 AND char_length(btrim(excerpt))>=5)),
 CHECK((status='pendiente' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_note IS NULL)
 OR (status IN ('revisada','observada') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND char_length(btrim(review_note))>=12))
);
CREATE INDEX lt10_sources_fts ON public.lt10_sources USING gin(search_vector);
CREATE INDEX lt10_sources_firm ON public.lt10_sources(firm_id,status,updated_at DESC);
CREATE INDEX lt10_sources_creator ON public.lt10_sources(firm_id,created_by);
CREATE INDEX lt10_sources_reviewer ON public.lt10_sources(firm_id,reviewed_by);

CREATE FUNCTION lt_private.guard_legal_source() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 NEW.revision:=1; NEW.status:='pendiente'; NEW.review_note:=NULL; NEW.reviewed_by:=NULL; NEW.reviewed_at:=NULL;
 NEW.created_at:=now(); NEW.updated_at:=now(); RETURN NEW;
 END IF;
 IF (NEW.id,NEW.firm_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.firm_id,OLD.created_by,OLD.created_at) THEN
 RAISE EXCEPTION 'No se permite transferir ni reemplazar una ficha'; END IF;
 IF (NEW.kind,NEW.authority,NEW.title,NEW.identifier,NEW.docket,NEW.decision_date,NEW.topics,NEW.summary,NEW.official_url,NEW.locator,NEW.excerpt)
 IS DISTINCT FROM (OLD.kind,OLD.authority,OLD.title,OLD.identifier,OLD.docket,OLD.decision_date,OLD.topics,OLD.summary,OLD.official_url,OLD.locator,OLD.excerpt) THEN
 NEW.revision:=OLD.revision+1; NEW.status:='pendiente'; NEW.review_note:=NULL; NEW.reviewed_by:=NULL; NEW.reviewed_at:=NULL;
 ELSE
 NEW.revision:=OLD.revision;
 IF (NEW.status,NEW.review_note,NEW.reviewed_by,NEW.reviewed_at) IS DISTINCT FROM (OLD.status,OLD.review_note,OLD.reviewed_by,OLD.reviewed_at) THEN
 IF lt_private.my_role() IS DISTINCT FROM 'abogado' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'La revision exige abogado'; END IF;
 IF NEW.status NOT IN ('revisada','observada') OR char_length(btrim(coalesce(NEW.review_note,'')))<12 THEN
 RAISE EXCEPTION 'Registre una constancia de revision de al menos 12 caracteres'; END IF;
 NEW.reviewed_by:=auth.uid(); NEW.reviewed_at:=now();
 END IF;
 END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.guard_legal_source() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt10_source_guard BEFORE INSERT OR UPDATE ON public.lt10_sources
 FOR EACH ROW EXECUTE FUNCTION lt_private.guard_legal_source();
CREATE TRIGGER lt10_source_audit AFTER INSERT OR UPDATE ON public.lt10_sources
 FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();

ALTER TABLE public.lt10_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt10_sources FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.lt10_sources TO authenticated;
GRANT INSERT(firm_id,kind,authority,title,identifier,docket,decision_date,topics,summary,official_url,locator,excerpt,created_by) ON public.lt10_sources TO authenticated;
GRANT UPDATE(kind,authority,title,identifier,docket,decision_date,topics,summary,official_url,locator,excerpt,status,review_note,reviewed_by,reviewed_at) ON public.lt10_sources TO authenticated;
CREATE POLICY lt10_sources_mfa ON public.lt10_sources AS RESTRICTIVE TO authenticated
 USING ((select (auth.jwt()->>'aal')='aal2' AND coalesce(auth.jwt()->>'is_anonymous','false')='false'))
 WITH CHECK ((select (auth.jwt()->>'aal')='aal2' AND coalesce(auth.jwt()->>'is_anonymous','false')='false'));
CREATE POLICY lt10_sources_read ON public.lt10_sources FOR SELECT TO authenticated
 USING (firm_id=(select lt_private.my_firm()) AND
 ((select lt_private.my_role()) IN ('abogado','auxiliar') OR ((select lt_private.my_role())='secretaria' AND status='revisada')));
CREATE POLICY lt10_sources_insert ON public.lt10_sources FOR INSERT TO authenticated
 WITH CHECK(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado' AND created_by=(select auth.uid()));
CREATE POLICY lt10_sources_update ON public.lt10_sources FOR UPDATE TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado')
 WITH CHECK(firm_id=(select lt_private.my_firm()) AND (select lt_private.my_role())='abogado');

CREATE FUNCTION public.lt10_review_source(p_id uuid,p_revision integer,p_status text,p_note text)
RETURNS SETOF public.lt10_sources LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF p_status NOT IN ('revisada','observada') OR p_revision IS NULL OR char_length(btrim(coalesce(p_note,'')))<12 THEN
 RAISE EXCEPTION 'Revision incompleta'; END IF;
 RETURN QUERY UPDATE public.lt10_sources SET status=p_status,review_note=btrim(p_note),reviewed_by=auth.uid(),reviewed_at=now()
 WHERE id=p_id AND revision=p_revision RETURNING *;
 IF NOT FOUND THEN RAISE EXCEPTION 'La ficha cambio o no tiene permiso. Actualice antes de revisar'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.lt10_review_source(uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lt10_review_source(uuid,integer,text,text) TO authenticated;

CREATE TABLE public.lt10_case_citations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES public.lt6_firms(id),
 case_id uuid NOT NULL,
 source_id uuid NOT NULL,
 source_revision integer NOT NULL,
 citation_snapshot jsonb NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,source_id,source_revision),
 FOREIGN KEY(firm_id,case_id) REFERENCES public.lt6_cases(firm_id,id),
 FOREIGN KEY(firm_id,source_id) REFERENCES public.lt10_sources(firm_id,id),
 FOREIGN KEY(firm_id,created_by) REFERENCES public.lt6_staff(firm_id,user_id)
);
CREATE INDEX lt10_citations_case ON public.lt10_case_citations(firm_id,case_id);
CREATE INDEX lt10_citations_source ON public.lt10_case_citations(firm_id,source_id);
CREATE INDEX lt10_citations_creator ON public.lt10_case_citations(firm_id,created_by);
CREATE FUNCTION lt_private.guard_case_citation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s public.lt10_sources;
BEGIN
 SELECT * INTO s FROM public.lt10_sources WHERE id=NEW.source_id AND firm_id=NEW.firm_id FOR SHARE;
 IF NOT FOUND OR s.status<>'revisada' OR char_length(btrim(s.excerpt))<5 OR char_length(btrim(s.locator))<2 THEN
 RAISE EXCEPTION 'Vincule solo fichas revisadas con fragmento y localizador'; END IF;
 NEW.source_revision:=s.revision;
 NEW.citation_snapshot:=jsonb_build_object('title',s.title,'identifier',s.identifier,'authority',s.authority,'docket',s.docket,'decision_date',s.decision_date,'official_url',s.official_url,'locator',s.locator,'excerpt',s.excerpt,'reviewed_by',s.reviewed_by,'reviewed_at',s.reviewed_at);
 NEW.created_at:=now(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lt_private.guard_case_citation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lt10_citation_guard BEFORE INSERT ON public.lt10_case_citations
 FOR EACH ROW EXECUTE FUNCTION lt_private.guard_case_citation();
CREATE TRIGGER lt10_citation_audit AFTER INSERT ON public.lt10_case_citations
 FOR EACH ROW EXECUTE FUNCTION lt_private.audit_change();
ALTER TABLE public.lt10_case_citations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lt10_case_citations FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.lt10_case_citations TO authenticated;
GRANT INSERT(firm_id,case_id,source_id,created_by) ON public.lt10_case_citations TO authenticated;
CREATE POLICY lt10_citations_mfa ON public.lt10_case_citations AS RESTRICTIVE TO authenticated
 USING ((select (auth.jwt()->>'aal')='aal2' AND coalesce(auth.jwt()->>'is_anonymous','false')='false'))
 WITH CHECK ((select (auth.jwt()->>'aal')='aal2' AND coalesce(auth.jwt()->>'is_anonymous','false')='false'));
CREATE POLICY lt10_citations_read ON public.lt10_case_citations FOR SELECT TO authenticated
 USING(firm_id=(select lt_private.my_firm()) AND lt_private.is_member(case_id) AND (select lt_private.my_role()) IN ('abogado','auxiliar'));
CREATE POLICY lt10_citations_insert ON public.lt10_case_citations FOR INSERT TO authenticated
 WITH CHECK(firm_id=(select lt_private.my_firm()) AND created_by=(select auth.uid()) AND lt_private.is_member(case_id) AND (select lt_private.my_role())='abogado');

-- Initial metadata only; no judicial holdings, excerpts or approvals are invented.
INSERT INTO public.lt10_sources(firm_id,kind,authority,title,identifier,topics,summary,official_url,created_by)
SELECT s.firm_id,'ley','legislacion',v.title,v.identifier,v.topics,
 'Referencia inicial al texto publicado en el Gestor Normativo. Pendiente de cotejo, vigencia y pertinencia por el abogado.',v.url,s.user_id
FROM (SELECT DISTINCT ON(firm_id) firm_id,user_id FROM public.lt6_staff WHERE active AND role='abogado' ORDER BY firm_id,created_at,user_id)s
CROSS JOIN (VALUES
 ('Código de Procedimiento Administrativo y de lo Contencioso Administrativo','Ley 1437 de 2011','administrativo CPACA','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=41249'),
 ('Código de Procedimiento Penal','Ley 906 de 2004','penal procedimiento','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=14787'),
 ('Código Penal Militar','Ley 1407 de 2010','penal militar','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=40200')
)v(title,identifier,topics,url);
NOTIFY pgrst,'reload schema';
COMMIT;
