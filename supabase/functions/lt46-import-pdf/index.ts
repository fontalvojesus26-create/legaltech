Deno.serve(() => new Response(JSON.stringify({error:'Importación cerrada'}), {status:410, headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
