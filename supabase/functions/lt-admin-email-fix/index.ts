// Administrative email correction completed. No credentials or operations remain.
Deno.serve(()=>new Response(JSON.stringify({error:'Servicio cerrado'}),{status:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
