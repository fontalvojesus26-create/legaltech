const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
async function credentialKey(secret,job){const base=await crypto.subtle.importKey('raw',encoder.encode(secret),'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('777-legaltech-test-credentials-v1'),info:encoder.encode(job.id+'|'+job.email)},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
const aad=job=>encoder.encode(job.firm_id+'|'+job.client_id+'|'+job.actor_id);
export async function encryptCredential(password,secret,job){const iv=crypto.getRandomValues(new Uint8Array(12)),key=await credentialKey(secret,job);return{credential_cipher:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(job)},key,encoder.encode(JSON.stringify({password}))))),credential_iv:b64(iv)};}
export async function decryptCredential(value,secret,job){if(!value.credential_cipher||!value.credential_iv)return null;const key=await credentialKey(secret,job),bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(value.credential_iv),additionalData:aad(job)},key,unb64(value.credential_cipher));const result=JSON.parse(decoder.decode(bytes));if(typeof result.password!=='string'||result.password.length<30)throw Error('Invalid encrypted credential');return result.password;}
export function createHandler({url,anonKey,serviceKey,allowedOrigins,fetchFn=fetch}){
 return async request=>{
  const origin=request.headers.get('origin');const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(origin&&allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin}: {})};
  const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
  if(origin&&!allowedOrigins.includes(origin))return reply({error:'Origen no autorizado'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Max-Age':'600'}});
  if(request.method!=='POST')return reply({error:'Método no disponible'},405);
  const auth=request.headers.get('authorization');if(!auth?.startsWith('Bearer ')||auth.length>10000)return reply({error:'Inicia sesión con ambas capas y tu autenticador'},401);
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!anonKey||!serviceKey)return reply({error:'El servicio de cuentas no está configurado'},503);
  let job=null,lease=null,actor=null;
  const call=async(path,{body,server=false,method='POST'}={})=>{const r=await fetchFn(url+path,{method,headers:{apikey:server?serviceKey:anonKey,Authorization:server?'Bearer '+serviceKey:auth,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});const data=await r.json().catch(()=>({}));if(!r.ok){const e=Error('Provider request failed');e.status=r.status;throw e;}return data;};
  const worker=(action,extra={})=>call('/rest/v1/rpc/lt23_account_worker',{server:true,body:{p_action:action,p_data:{request_id:job.id,actor_id:actor.id,...extra}}});
  try{
   const length=Number(request.headers.get('content-length')||0);if(length>7000)return reply({error:'Solicitud demasiado grande'},413);
   const raw=await request.text();if(raw.length>7000)return reply({error:'Solicitud demasiado grande'},413);let input;try{input=JSON.parse(raw);}catch{return reply({error:'Solicitud inválida'},400);}
   if(!uuid.test(input?.request_id)||!uuid.test(input?.client_id)||typeof input.display_name!=='string'||input.display_name.trim().length<2||input.display_name.trim().length>180||typeof input.note!=='string'||input.note.trim().length<5||input.note.trim().length>1500||input.confirm_test!==true)return reply({error:'Completa el cliente, nombre y constancia; confirma la cuenta de prueba'},400);
   actor=await call('/auth/v1/user',{method:'GET'});if(!uuid.test(actor.id))return reply({error:'Identidad no válida'},401);
   job=await call('/rest/v1/rpc/lt23_accounts',{body:{p_action:'prepare',p_data:{request_id:input.request_id,client_id:input.client_id,display_name:input.display_name.trim(),note:input.note.trim(),confirm_test:true}}});
   if(job?.id!==input.request_id||job.actor_id!==actor.id||job.client_id!==input.client_id||job.email!=='cliente.'+input.request_id.replaceAll('-','')+'@777legaltech.example.invalid')return reply({error:'La autorización no corresponde a esta solicitud'},403);
   const claim=await worker('claim');if(claim.busy)return reply({error:'La creación sigue en curso. Espera un momento y reintenta la misma solicitud.',retryable:true},409);
   if(claim.state==='created'){const password=await decryptCredential(claim,serviceKey,job);return reply({request_id:job.id,user_id:claim.user_id,email:claim.email,display_name:job.display_name,password,credential_expires_at:claim.credential_expires_at,already_created:true});}
   lease=claim.lease_id;if(!uuid.test(lease))throw Error('Invalid claim');
   let password=await decryptCredential(claim,serviceKey,job);
   if(!password){password='Lt23!'+b64(crypto.getRandomValues(new Uint8Array(32)));const encrypted=await encryptCredential(password,serviceKey,job);const saved=await worker('save_credential',{lease_id:lease,...encrypted});password=await decryptCredential(saved,serviceKey,job);}
   let found=await worker('lookup',{lease_id:lease}),userId=found.user_id;
   if(!userId){try{const created=await call('/auth/v1/admin/users',{server:true,body:{email:job.email,password,email_confirm:true,app_metadata:{legaltech_test_account:true}}});userId=created.id||created.user?.id;}catch(error){found=await worker('lookup',{lease_id:lease});userId=found.user_id;if(!userId)throw error;}}
   if(!uuid.test(userId))throw Error('Invalid created user');
   const completed=await worker('complete',{lease_id:lease,user_id:userId});lease=null;
   return reply({request_id:job.id,user_id:userId,email:job.email,display_name:job.display_name,password,credential_expires_at:completed.credential_expires_at,already_created:false});
  }catch(error){
   if(job&&lease)try{await worker('release',{lease_id:lease});}catch{}
   const status=[401,403].includes(error.status)?403:503;
   return reply({error:status===403?'La cuenta administradora no tiene autorización vigente para esta operación.':'No se completó la creación. Reintenta la misma solicitud; se conservará su identificador.',retryable:status!==403},status);
  }
 };
}
