Deno.serve(()=>new Response(JSON.stringify({error:'Importación finalizada; no se admiten nuevas cargas'}),{status:410,headers:{'Content-Type':'application/json'}}));
