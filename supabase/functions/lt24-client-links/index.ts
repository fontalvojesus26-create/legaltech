import {createLinkHandler}from './handler.mjs';
Deno.serve(createLinkHandler({url:Deno.env.get('SUPABASE_URL')||'',anonKey:Deno.env.get('SUPABASE_ANON_KEY')||'',serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',siteOrigin:'https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site',mode:'issue'}));
