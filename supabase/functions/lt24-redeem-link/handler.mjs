const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=v=>btoa(String.fromCharCode(...v)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64=v=>Uint8Array.from(atob(v.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-v.length%4)%4)),c=>c.charCodeAt(0));
export const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
async function key(secret,job){const base=await crypto.subtle.importKey('raw',enc.encode(secret),'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('777-client-links-v1'),info:enc.encode(job.id+'|'+job.email)},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
const aad=job=>enc.encode(job.firm_id+'|'+job.client_id+'|'+job.actor_id);
export async function seal(value,secret,job){const iv=crypto.getRandomValues(new Uint8Array(12));return {cipher:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(job)},await key(secret,job),enc.encode(JSON.stringify(value))))),iv:b64(iv)};}
export async function unseal(value,secret,job){return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(value.iv),additionalData:aad(job)},await key(secret,job),unb64(value.cipher))));}
export function createLinkHandler({url,anonKey,serviceKey,siteOrigin,mode='issue',fetchFn=fetch}){
 return async request=>{
  const origin=request.headers.get('origin'),allowed=origin===siteOrigin;
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':siteOrigin}:{})};
  const reply=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
  if(origin&&!allowed)return reply({error:'Origen no autorizado'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Max-Age':'600'}});
  if(request.method!=='POST')return reply({error:'Método no disponible'},405);
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!anonKey||!serviceKey||!/^https:\/\//.test(siteOrigin))return reply({error:'Servicio no disponible'},503);
  const bearer=request.headers.get('authorization');let job,lease,actor,secretHash,verifiedToken;
  async function call(path,{body,server=false,token=bearer,method='POST'}={}){
   const res=await fetchFn(url+path,{method,headers:{apikey:server?serviceKey:anonKey,...(server?{Authorization:'Bearer '+serviceKey}:token?{Authorization:token}:{}),'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
   const value=await res.json().catch(()=>({}));if(!res.ok){const e=Error('Provider request failed');e.status=res.status;throw e;}return value;
  }
  const worker=(action,data={})=>call('/rest/v1/rpc/lt24_link_worker',{server:true,body:{p_action:action,p_data:{request_id:job.id,...(actor?{actor_id:actor.id}:{}),...(secretHash?{secret_hash:secretHash}:{}),...(lease?{lease_id:lease}:{}),...data}}});
  try{
   if(Number(request.headers.get('content-length')||0)>7000)return reply({error:'Solicitud demasiado grande'},413);
   const raw=await request.text();if(raw.length>7000)return reply({error:'Solicitud demasiado grande'},413);
   let input;try{input=JSON.parse(raw);}catch{return reply({error:'Solicitud inválida'},400);}
   if(!uuid.test(input?.request_id))return reply({error:'Solicitud inválida'},400);
   if(mode==='redeem'){
    if(!/^[A-Za-z0-9_-]{43}$/.test(input.key||''))return reply({error:'Enlace no disponible o vencido'},403);
    job={id:input.request_id};secretHash=await digest(input.key);job=await worker('redeem');lease=job.lease_id;
    const stored=await unseal(job,serviceKey,job);
    if(stored.key!==input.key||!['invite','recovery'].includes(job.auth_type)||typeof stored.token_hash!=='string'||stored.token_hash.length<30)throw Error('Invalid sealed link');
    const session=await call('/auth/v1/verify',{token:null,body:{token_hash:stored.token_hash,type:job.auth_type}});
    if(session.user?.id!==job.user_id||!session.access_token||!session.refresh_token)throw Error('Invalid verified identity');
    verifiedToken=session.access_token;
    const claims=JSON.parse(new TextDecoder().decode(unb64(session.access_token.split('.')[1])));
    if(!uuid.test(claims.session_id))throw Error('Missing verified session');
    await worker('verified',{user_id:job.user_id,session_id:claims.session_id});lease=null;
    return reply({request_id:job.id,access_token:session.access_token,refresh_token:session.refresh_token,expires_in:session.expires_in,user:{id:session.user.id,email:session.user.email}});
   }
   if(!bearer?.startsWith('Bearer ')||bearer.length>10000)return reply({error:'Ingresa con ambas capas y tu autenticador'},401);
   if(!uuid.test(input.client_id)||!['invite','recovery'].includes(input.kind)||typeof input.email!=='string'||input.email.length>254||typeof input.display_name!=='string'||input.display_name.trim().length<2||input.display_name.length>180||typeof input.note!=='string'||input.note.trim().length<5||input.note.length>1500||input.confirm_delivery!==true)return reply({error:'Completa destinatario, cliente y constancia y confirma la entrega privada'},400);
   actor=await call('/auth/v1/user',{method:'GET'});if(!uuid.test(actor.id))throw Error('Invalid actor');
   job=await call('/rest/v1/rpc/lt24_links',{body:{p_action:'prepare',p_data:input}});
   if(job.id!==input.request_id||job.actor_id!==actor.id||job.client_id!==input.client_id||job.email!==input.email.trim().toLowerCase()||job.kind!==input.kind)throw Error('Invalid job');
   const claim=await worker('claim');if(claim.busy)return reply({error:'La generación sigue en curso; reintenta la misma solicitud.',retryable:true},409);
   let stored,expires,viewUntil;
   if(claim.state==='ready'){stored=await unseal(claim,serviceKey,job);expires=claim.expires_at;viewUntil=claim.view_until;}
   else{
    lease=claim.lease_id;if(!uuid.test(lease))throw Error('Invalid lease');
    let found=await worker('lookup'),userId=found.user_id;
    if(!userId){
     try{const created=await call('/auth/v1/admin/users',{server:true,body:{email:job.email,email_confirm:false,password:'Lt24!'+b64(crypto.getRandomValues(new Uint8Array(40))),app_metadata:{lt24_binding_email:job.email,lt24_binding_firm:job.firm_id,lt24_binding_client:job.client_id}}});userId=created.id||created.user?.id;}
     catch(error){found=await worker('lookup');userId=found.user_id;if(!userId)throw error;}
    }
    if(!uuid.test(userId))throw Error('Invalid recipient');
    const bound=await worker('bind',{user_id:userId});
    const generated=await call('/auth/v1/admin/generate_link',{server:true,body:{type:bound.auth_type,email:job.email}});
    if(generated.id!==userId||generated.verification_type!==bound.auth_type||typeof generated.hashed_token!=='string'||generated.hashed_token.length<30||generated.hashed_token.length>200)throw Error('Invalid generated link');
    stored={key:b64(crypto.getRandomValues(new Uint8Array(32))),token_hash:generated.hashed_token};
    const issued=await worker('issued',{...await seal(stored,serviceKey,job),secret_hash:await digest(stored.key),auth_type:bound.auth_type});
    lease=null;expires=issued.expires_at;viewUntil=issued.view_until;
   }
   return reply({request_id:job.id,email:job.email,display_name:job.display_name,kind:job.kind,link:siteOrigin+'/acceso-cliente.html#request='+job.id+'&key='+stored.key,expires_at:expires,view_until:viewUntil,delivery:'manual'});
  }catch(error){
   if(mode==='redeem'){
    if(job&&lease)try{await worker('redeem_failed');}catch{}
    if(verifiedToken)try{await call('/auth/v1/logout?scope=local',{token:'Bearer '+verifiedToken});}catch{}
    return reply({error:'Enlace no disponible, usado o vencido. Solicita uno nuevo al despacho.'},403);
   }
   if(job&&lease)try{await worker('release');}catch{}
   const status=[400,401,403,409,422].includes(error.status)?403:503;
   return reply({error:status===403?'La solicitud no está autorizada o ya no está vigente. Revisa el destinatario y prepara otra si corresponde.':'No se completó la generación. Reintenta la misma solicitud; no se enviaron correos.',retryable:status!==403},status);
  }
 };
}
