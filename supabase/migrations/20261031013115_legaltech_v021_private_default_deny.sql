BEGIN;
CREATE POLICY lt21_client_deny ON lt_private.lt21_access_events TO authenticated USING(false)WITH CHECK(false);
CREATE POLICY lt21_client_deny ON lt_private.lt21_portal_release TO authenticated USING(false)WITH CHECK(false);
COMMIT;
