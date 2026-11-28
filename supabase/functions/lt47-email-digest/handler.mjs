// Resumen diario por correo. Solo envía conteos: ningún título de proceso,
// parte, fecha ni documento sale hacia el proveedor de correo.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const email=/^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}$/;
const n=v=>Number.isInteger(v)&&v>=0&&v<100000?v:0;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plural=(k,one,many)=>k===1?one:many;

export function digestLines(counts={}){
 const c=Object.fromEntries(['terminos_vencidos','terminos_hoy','terminos_proximos','terminos_sin_revisar','tareas','judicial_por_cotejar','dias_aviso'].map(k=>[k,n(counts[k])]));
 const lines=[];
 if(c.terminos_vencidos)lines.push(`${c.terminos_vencidos} ${plural(c.terminos_vencidos,'término vencido sin cerrar','términos vencidos sin cerrar')}`);
 if(c.terminos_hoy)lines.push(`${c.terminos_hoy} ${plural(c.terminos_hoy,'término vence hoy','términos vencen hoy')}`);
 if(c.terminos_proximos)lines.push(`${c.terminos_proximos} ${plural(c.terminos_proximos,'término vence','términos vencen')} en los próximos ${c.dias_aviso||7} días`);
 if(c.terminos_sin_revisar)lines.push(`${c.terminos_sin_revisar} ${plural(c.terminos_sin_revisar,'término registrado espera','términos registrados esperan')} tu revisión`);
 if(c.tareas)lines.push(`${c.tareas} ${plural(c.tareas,'tarea pendiente','tareas pendientes')} con fecha cercana`);
 if(c.judicial_por_cotejar)lines.push(`${c.judicial_por_cotejar} ${plural(c.judicial_por_cotejar,'novedad judicial','novedades judiciales')} por cotejar`);
 return {lines,urgent:c.terminos_vencidos+c.terminos_hoy>0};
}

export function renderDigest({name,counts,portalUrl}){
 const {lines,urgent}=digestLines(counts);
 const subject=(urgent?'Urgente: ':'')+'Tus pendientes en 777 Legaltech';
 const hello='Hola'+(name?' '+String(name).slice(0,80):'')+',';
 const foot='Por seguridad, este correo no incluye nombres de procesos ni clientes. Entra al portal con tu MFA para ver el detalle. Leer este aviso no cierra ni valida ningún término.';
 const text=[hello,'',...lines.map(l=>'- '+l),'','Entra al portal: '+portalUrl,'',foot].join('\n');
 const html=`<p>${escape(hello)}</p><ul>${lines.map(l=>`<li>${escape(l)}</li>`).join('')}</ul><p><a href="${escape(portalUrl)}">Entrar al portal</a></p><p style="color:#666;font-size:12px">${escape(foot)}</p>`;
 return {subject,text,html,lines};
}

export function createDigestHandler({url,serviceKey,resendKey,from,portalUrl,fetchFn=fetch}){
 return async request=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(request.method!=='POST'||request.headers.has('origin'))return reply({error:'Servicio reservado al despacho programado'},403);
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!serviceKey)return reply({error:'Configuración no disponible'},503);
  if(!resendKey)return reply({error:'Falta RESEND_API_KEY'},503);
  if(!/^re_[A-Za-z0-9_-]{10,200}$/.test(resendKey.trim()))return reply({error:'RESEND_API_KEY no tiene el formato re_...'},503);
  resendKey=resendKey.trim();
  let key;
  try{const raw=await request.text();if(raw.length>500)return reply({error:'Solicitud inválida'},400);key=JSON.parse(raw).key;}catch{return reply({error:'Solicitud inválida'},400);}
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))return reply({error:'Solicitud inválida'},400);
  const worker=async(action,data={})=>{
   const r=await fetchFn(url+'/rest/v1/rpc/lt47_worker',{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:action,p_data:{key,...data}}),signal:AbortSignal.timeout(15000)});
   const v=await r.json().catch(()=>({}));if(!r.ok)throw Error('worker');return v;
  };
  let claim;try{claim=await worker('claim');}catch{return reply({error:'No autorizado'},403);}
  const items=Array.isArray(claim.items)?claim.items.slice(0,200):[];
  let sent=0,failed=0;
  for(const item of items){
   if(!uuid.test(item.log_id))continue;
   if(typeof item.email!=='string'||!email.test(item.email)){failed++;await worker('record',{log_id:item.log_id,status:'fallido',error_code:'correo_invalido'}).catch(()=>{});continue;}
   const msg=renderDigest({name:item.name,counts:item.counts,portalUrl});
   if(!msg.lines.length){await worker('record',{log_id:item.log_id,status:'fallido',error_code:'sin_pendientes'}).catch(()=>{});continue;}
   try{
    const r=await fetchFn('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+resendKey,'Content-Type':'application/json'},
     body:JSON.stringify({from,to:[item.email],subject:msg.subject,text:msg.text,html:msg.html}),signal:AbortSignal.timeout(15000)});
    const v=await r.json().catch(()=>({}));
    if(!r.ok)throw Object.assign(Error('resend'),{code:r.status===429?'limite_proveedor':r.status===403?'remitente_no_verificado':'proveedor'});
    await worker('record',{log_id:item.log_id,status:'enviado',provider_id:/^[A-Za-z0-9_-]{1,100}$/.test(v.id||'')?v.id:''});sent++;
   }catch(e){failed++;await worker('record',{log_id:item.log_id,status:'fallido',error_code:e.code||'red'}).catch(()=>{});}
  }
  return reply({day:claim.day,sent,failed});
 };
}
