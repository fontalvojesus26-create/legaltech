const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha=/^[a-f0-9]{64}$/;
export function validateArchiveInput(input){
 if(!input||!uuid.test(input.request_id)||!uuid.test(input.file_id)||!sha.test(input.sha256)||!Number.isInteger(input.size_bytes)||input.size_bytes<8||input.size_bytes>5242880||!['sentencia','auto','notificacion','candidato'].includes(input.document_kind)||!Number.isInteger(input.page_count)||input.page_count<1||input.page_count>10000||input.confirm_original!==true)return false;
 return [['title',3,250],['locator',2,250],['note',10,1500]].every(([key,min,max])=>typeof input[key]==='string'&&input[key].trim().length>=min&&input[key].length<=max);
}
export async function checkedPdf(response,expectedSize,expectedSha){
 if(!response.ok||!Number.isInteger(expectedSize)||expectedSize<8||expectedSize>5242880||!sha.test(expectedSha))throw Error('PDF unavailable');
 const length=response.headers.get('content-length');if(length&&Number(length)!==expectedSize)throw Error('Invalid size');
 const reader=response.body?.getReader();if(!reader)throw Error('Empty PDF');
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>expectedSize)throw Error('PDF too large');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}
 if(size!==expectedSize)throw Error('Invalid PDF size');
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Invalid PDF signature');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(hash!==expectedSha)throw Error('PDF hash mismatch');return bytes;
}
export function createArchiveHandler({url,anonKey,serviceKey,siteOrigin,fetchFn=fetch}){
 return async request=>{
  const origin=request.headers.get('origin'),allowed=origin===siteOrigin;
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':siteOrigin}:{})};
  const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
  if(origin&&!allowed)return reply({error:'Origen no autorizado'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type'}});
  if(request.method!=='POST')return reply({error:'Método no disponible'},405);
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!anonKey||!serviceKey)return reply({error:'Servicio no disponible'},503);
  const bearer=request.headers.get('authorization');if(!bearer?.startsWith('Bearer ')||bearer.length>10000)return reply({error:'Ingresa con ambas capas y tu autenticador'},401);
  let job=null,actor=null,lease=null;
  const call=async(path,{server=false,method='POST',body}={})=>{
   const response=await fetchFn(url+path,{method,headers:{apikey:server?serviceKey:anonKey,Authorization:server?'Bearer '+serviceKey:bearer,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(15000)});
   const value=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(Error('Request unavailable'),{status:response.status});return value;
  };
  const worker=action=>call('/rest/v1/rpc/lt26_archive_worker',{server:true,body:{p_action:action,p_data:{job_id:job.job_id,actor_id:actor.id,...(lease?{lease_id:lease}:{}),...(action==='finish'?{verified_sha256:job.sha256,verified_size:job.size_bytes}:{})}}});
  try{
   if(Number(request.headers.get('content-length')||0)>7000)return reply({error:'Solicitud demasiado grande'},413);
   const raw=await request.text();if(raw.length>7000)return reply({error:'Solicitud demasiado grande'},413);
   let input;try{input=JSON.parse(raw);}catch{return reply({error:'Solicitud inválida'},400);}
   if(!validateArchiveInput(input))return reply({error:'Completa clasificación, páginas y constancia y confirma el PDF original'},400);
   actor=await call('/auth/v1/user',{method:'GET'});if(!uuid.test(actor.id))throw Error('Invalid identity');
   job=await call('/rest/v1/rpc/lt26_archive',{body:{p_action:'prepare',p_data:input}});
   if(job.job_id!==input.request_id||job.file_id!==input.file_id||job.sha256!==input.sha256||!uuid.test(job.case_id))throw Error('Invalid job');
   const claimed=await worker('claim');if(claimed.busy)return reply({error:'Hay una incorporación en curso. Reintenta la misma solicitud.',retryable:true},409);
   if(claimed.job_id!==job.job_id||claimed.file_id!==job.file_id||claimed.case_id!==job.case_id||claimed.sha256!==job.sha256)throw Error('Invalid claim');
   if(claimed.state==='complete'){if(!uuid.test(claimed.document_id))throw Error('Invalid result');return reply(claimed);}
   job=claimed;lease=job.lease_id;
   if(!uuid.test(lease)||!uuid.test(job.firm_id)||!uuid.test(job.watch_id)||!uuid.test(job.target_id)||job.size_bytes!==input.size_bytes
   ||job.object_path!==job.firm_id+'/'+job.case_id+'/'+job.target_id+'/original.pdf'
   ||job.source_path!==job.firm_id+'/'+job.watch_id+'/'+job.file_id+'/attachment.pdf')throw Error('Invalid copy path');
   const source=await fetchFn(url+'/storage/v1/object/authenticated/777-legaltech-sync/'+job.source_path,{headers:{apikey:anonKey,Authorization:bearer},redirect:'error',signal:AbortSignal.timeout(20000)});
   const bytes=await checkedPdf(source,job.size_bytes,job.sha256);
   const destination='/storage/v1/object/777-legaltech-sentencias/'+job.object_path;
   // Stable path and no upsert: a lost response can be retried without replacing bytes.
   let upload;
   try{upload=await fetchFn(url+destination,{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/pdf','x-upsert':'false'},body:bytes,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{}
   if(upload&&!upload.ok&&![400,409].includes(upload.status))throw Error('Copy unavailable');
   const persisted=await fetchFn(url+'/storage/v1/object/authenticated/777-legaltech-sentencias/'+job.object_path,{headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey},redirect:'error',signal:AbortSignal.timeout(20000)});
   await checkedPdf(persisted,job.size_bytes,job.sha256);
   const result=await worker('finish');lease=null;
   if(result.state!=='complete'||!uuid.test(result.document_id)||result.job_id!==job.job_id||result.file_id!==job.file_id||result.sha256!==job.sha256||result.case_id!==job.case_id)throw Error('Invalid result');return reply(result);
  }catch(error){
   if(job&&actor&&lease)try{await worker('release');}catch{}
   const denied=[400,401,403,422].includes(error.status);
   return reply({error:denied?'La incorporación no está autorizada o la identidad cambió. Revisa el expediente.':'No se completó la incorporación. Reintenta la misma solicitud; el archivo no se sobrescribe.',retryable:!denied},denied?403:503);
  }
 };
}
