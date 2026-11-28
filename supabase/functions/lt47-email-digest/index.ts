import {createDigestHandler}from './handler.mjs';
// Called once a day by pg_cron (lt_private.lt47_dispatch). The body carries a key
// that only Vault and this worker RPC know; browsers are rejected.
Deno.serve(createDigestHandler({
 url:Deno.env.get('SUPABASE_URL')||'',
 serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',
 resendKey:Deno.env.get('RESEND_API_KEY')||'',
 from:Deno.env.get('LT47_FROM')||'777 Legaltech <onboarding@resend.dev>',
 portalUrl:Deno.env.get('LT47_PORTAL_URL')||'https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site/'
}));
