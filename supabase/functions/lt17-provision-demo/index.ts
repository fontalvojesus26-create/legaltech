// Provisioning completed. No setup token, credentials or administrative path remain.
Deno.serve(()=>new Response('Provisioning retired',{status:410}));
