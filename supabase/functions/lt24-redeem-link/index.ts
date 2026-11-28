import {createLinkHandler}from './handler.mjs';
// No session exists yet. The opaque, expiring one-use secret is checked server-side
// before exchanging the hidden provider token. No business data is returned.
Deno.serve(createLinkHandler({url:Deno.env.get('SUPABASE_URL')||'',anonKey:Deno.env.get('SUPABASE_ANON_KEY')||'',serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',siteOrigin:'https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site',mode:'redeem'}));
