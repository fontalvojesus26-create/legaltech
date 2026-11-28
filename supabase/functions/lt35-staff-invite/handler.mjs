const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
const randomPassword=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')+'!Aa9';

export function createStaffInviteHandler({url,serviceKey,siteOrigin,fetchFn=fetch}){
 return async request=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(request.method!=='POST'||request.headers.has('origin'))return reply({error:'Servicio reservado a la provisión autorizada'},403);
  let job,lease,keyHash,stage='validate';
  async function call(path,body){
   const r=await fetchFn(url+path,{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
   const value=await r.json().catch(()=>({}));
   if(!r.ok){
    const error=Error('No se completó la provisión');
    error.providerStatus=r.status;
    error.providerCode=typeof value.code==='string'&&/^[a-zA-Z0-9_]{1,80}$/.test(value.code)?value.code:undefined;
    throw error;
   }
   return value;
  }
  const worker=(action,data={})=>call('/rest/v1/rpc/lt35_staff_worker',{
   p_action:action,p_data:{request_id:job.id,key_hash:keyHash,...(lease?{lease_id:lease}:{}),...data}
  });
  try{
   if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!serviceKey)throw Error('Configuración no disponible');
   const raw=await request.text();
   if(raw.length>1500)return reply({error:'Solicitud inválida'},400);
   const input=JSON.parse(raw);
   if(!uuid.test(input.request_id)||!/^[A-Za-z0-9_-]{43}$/.test(input.key||''))return reply({error:'Solicitud inválida'},400);
   job={id:input.request_id};keyHash=await digest(input.key);
   stage='claim';job=await worker('claim');lease=job.lease_id;
   if(!uuid.test(job.id)||!uuid.test(lease)||typeof job.email!=='string')throw Error('Solicitud inválida');
   stage='lookup';let found=await worker('lookup'),userId=found.user_id;
   if(!userId){
    try{
     stage='create_user';const created=await call('/auth/v1/admin/users',{email:job.email,email_confirm:false,password:randomPassword(),
      app_metadata:{lt35_invitation:job.id,lt35_firm:job.firm_id}});
     userId=created.id||created.user?.id;
    }catch(error){found=await worker('lookup');userId=found.user_id;if(!userId)throw error;}
   }
   if(!uuid.test(userId))throw Error('Cuenta no disponible');
   stage='bind';await worker('bind',{user_id:userId});
   stage='generate_link';const generated=await call('/auth/v1/admin/generate_link',{type:'invite',email:job.email});
   if(generated.id!==userId||generated.verification_type!=='invite'
    ||typeof generated.hashed_token!=='string'||!/^[A-Za-z0-9_-]{30,200}$/.test(generated.hashed_token))throw Error('Invitación discordante');
   stage='ready';const issued=await worker('ready',{user_id:userId});
   lease=null;
   return reply({email:job.email,request_id:job.id,expires_at:issued.expires_at,
    link:siteOrigin+'/activar-equipo.html?request='+job.id+'#token_hash='+generated.hashed_token});
  }catch(error){
   if(job&&lease)try{await worker('release');}catch{}
   return reply({error:'No se completó la activación. Revisa la solicitud antes de reintentar.',
    stage,provider_status:error.providerStatus,provider_code:error.providerCode},403);
  }
 };
}
