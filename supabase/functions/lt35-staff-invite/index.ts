import {createStaffInviteHandler}from './handler.mjs';
// The endpoint authenticates each request against a private, expiring job secret.
Deno.serve(createStaffInviteHandler({
 url:Deno.env.get('SUPABASE_URL')||'',
 serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',
 siteOrigin:'https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site'
}));
