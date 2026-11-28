import {createSyncHandler}from './handler.mjs';
// The short-lived, one-use job capability is generated in the private database.
// No provider/user data is accepted from the caller and no business data is returned.
Deno.serve(createSyncHandler({url:Deno.env.get('SUPABASE_URL')||'',serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||''}));
