-- Scoped QA adaptation; not a production migration. Keep existing admin invitations intact.
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.lt6_cases WHERE id='a0000000-0000-4000-8000-000000000003' AND firm_id='a0000000-0000-4000-8000-000000000001' AND title='A-ENSAYO')
 OR (SELECT count(*) FROM public.lt6_firms)<>2 THEN RAISE EXCEPTION 'Se esperaba únicamente el entorno de ensayo'; END IF;
END $guard$;
ALTER TABLE lt_private.lt35_staff_invites
 ADD COLUMN access_scope text NOT NULL DEFAULT 'administrador' CHECK (access_scope IN ('abogado','administrador'));
ALTER TABLE lt_private.lt35_staff_invites ALTER COLUMN access_scope SET DEFAULT 'abogado';
CREATE OR REPLACE FUNCTION lt_private.lt35_staff_self(p_action text,p_request_id uuid)RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE j lt_private.lt35_staff_invites;u auth.users;v auth.sessions;sid uuid;
BEGIN
 sid:=(auth.jwt()->>'session_id')::uuid;
 SELECT * INTO j FROM lt_private.lt35_staff_invites WHERE id=p_request_id AND user_id=auth.uid()FOR UPDATE;
 SELECT * INTO u FROM auth.users WHERE id=auth.uid()AND email_confirmed_at IS NOT NULL
  AND(banned_until IS NULL OR banned_until<clock_timestamp());
 SELECT * INTO v FROM auth.sessions WHERE id=sid AND user_id=auth.uid()
  AND(not_after IS NULL OR not_after>clock_timestamp());
 IF j.id IS NULL OR u.id IS NULL OR v.id IS NULL OR j.state NOT IN('ready','accepted')
  OR j.email IS DISTINCT FROM lower(u.email) OR j.expires_at<=clock_timestamp()
  OR u.raw_app_meta_data->>'lt35_invitation' IS DISTINCT FROM j.id::text
  OR v.created_at<j.issued_at-interval '5 seconds' THEN RAISE EXCEPTION 'Activación no disponible' USING ERRCODE='42501';END IF;
 IF p_action='check' THEN RETURN jsonb_build_object('email',j.email,'display_name',j.display_name,'accepted',j.state='accepted');END IF;
 IF p_action<>'finish' THEN RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023';END IF;
 IF coalesce(auth.jwt()->>'aal','')<>'aal2' OR v.aal::text<>'aal2'
  OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors WHERE user_id=u.id AND factor_type='totp' AND status='verified')
  OR encode(extensions.digest(u.encrypted_password,'sha256'),'hex') IS NOT DISTINCT FROM j.password_fingerprint
 THEN RAISE EXCEPTION 'Completa la contraseña y verifica tu autenticador' USING ERRCODE='42501';END IF;
 IF j.state='accepted' THEN RETURN jsonb_build_object('completed',true);END IF;
 IF EXISTS(SELECT 1 FROM public.lt6_staff WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM lt_private.lt22_client_accounts WHERE user_id=u.id)
 THEN RAISE EXCEPTION 'La cuenta ya tiene otra vinculación' USING ERRCODE='42501';END IF;
 INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role,active)VALUES(u.id,j.firm_id,j.display_name,'abogado',true);
 IF j.access_scope='administrador' THEN
 INSERT INTO lt_private.lt17_access_grants(user_id,firm_id,access_role)VALUES(u.id,j.firm_id,'administrador');
 END IF;
 UPDATE lt_private.lt35_staff_invites SET state='accepted',accepted_at=clock_timestamp(),activation_session_id=sid
  WHERE id=j.id;
 RETURN jsonb_build_object('completed',true);
END $$;
