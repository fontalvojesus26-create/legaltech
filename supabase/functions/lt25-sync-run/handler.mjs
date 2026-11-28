import {createCpnuConnector}from './connector.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',typeof b==='string'?new TextEncoder().encode(b):b))].map(n=>n.toString(16).padStart(2,'0')).join('');
const toHex=b=>[...new Uint8Array(b)].map(n=>n.toString(16).padStart(2,'0')).join(''),fromHex=s=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16)),enc=new TextEncoder();
async function dispatchKeys(secret){const derive=label=>crypto.subtle.digest('SHA-256',enc.encode(secret+label));return {encryption:await crypto.subtle.importKey('raw',await derive(':enc'),'AES-CBC',false,['encrypt','decrypt']),authentication:await crypto.subtle.importKey('raw',await derive(':mac'),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])};}
export async function sealDispatch(requestId,capability,secret){const keys=await dispatchKeys(secret),iv=crypto.getRandomValues(new Uint8Array(16)),sealed=toHex(await crypto.subtle.encrypt({name:'AES-CBC',iv},keys.encryption,enc.encode(capability))),ivHex=toHex(iv);return {request_id:requestId,iv:ivHex,sealed,mac:toHex(await crypto.subtle.sign('HMAC',keys.authentication,enc.encode(requestId+'|'+ivHex+'|'+sealed)))};}
export async function openDispatch(input,secret){const keys=await dispatchKeys(secret),message=enc.encode(input.request_id+'|'+input.iv+'|'+input.sealed);if(!await crypto.subtle.verify('HMAC',keys.authentication,fromHex(input.mac),message))throw Error('Invalid dispatch signature');return new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt({name:'AES-CBC',iv:fromHex(input.iv)},keys.encryption,fromHex(input.sealed)));}
export function createSyncHandler({url,serviceKey,fetchFn=fetch,sourceFetch=fetch,pause,connectorFactory=createCpnuConnector}){
 return async request=>{
  const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  // This is a server-to-server receiver. There is no browser CORS grant.
  if(request.headers.has('origin'))return reply({error:'Canal no autorizado'},403);
  if(request.method!=='POST')return reply({error:'Método no disponible'},405);
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!serviceKey)return reply({error:'Servicio no disponible'},503);
  let runId,capabilityHash,lease;
  async function worker(action,data={}){
   const r=await fetchFn(url+'/rest/v1/rpc/lt25_worker',{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_data:{request_id:runId,capability_hash:capabilityHash,...(lease?{lease_id:lease}:{}),...data}}),signal:AbortSignal.timeout(12000)});
   const v=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error('Worker request failed'),{workerStatus:r.status});if(v.cancelled)throw Object.assign(Error('Cancelled'),{cancelled:true});return v;
  }
  try{
   if(Number(request.headers.get('content-length')||0)>1500)return reply({error:'Solicitud inválida'},400);
   const raw=await request.text();if(raw.length>1500)return reply({error:'Solicitud inválida'},400);let input;try{input=JSON.parse(raw);}catch{return reply({error:'Solicitud inválida'},400);}
   if(!uuid.test(input?.request_id)||!/^[a-f0-9]{32}$/.test(input.iv||'')||!/^[a-f0-9]{160}$/.test(input.sealed||'')||!/^[a-f0-9]{64}$/.test(input.mac||''))return reply({error:'Ejecución no autorizada'},403);
   runId=input.request_id;const transport=await worker('transport');
   if(typeof transport.transport_key!=='string'||transport.transport_key.length<32)throw Error('Transport key unavailable');
   const capability=await openDispatch(input,transport.transport_key);if(!/^[a-f0-9]{64}$/.test(capability))throw Error('Invalid capability');capabilityHash=await hash(capability);
   const claimed=await worker('claim');lease=claimed.lease_id;if(!uuid.test(lease)||!claimed.watch?.docket)throw Error('Invalid claim');
   const cpnu=connectorFactory({fetchFn:sourceFetch,...(pause?{pause}:{})}),snapshot=await cpnu.inspect(claimed.watch);
   await worker('stage_snapshot',{snapshot});
   let filesPartial=false;
   if(['consultado','parcial'].includes(snapshot.status)){
    const needed=snapshot.documents.filter(d=>!(claimed.known_files||[]).some(f=>f.remote_id===d.remote_id&&f.metadata_hash===d.hash&&Date.parse(f.created_at)>Date.now()-7*86400000));
    filesPartial=needed.length>2;
    for(const doc of needed.slice(0,2)){
     try{
      const bytes=await cpnu.download(doc.remote_id),sha256=await hash(bytes);
      const staged=await worker('stage_file',{remote_id:doc.remote_id,metadata_hash:doc.hash,sha256,size_bytes:bytes.length});
      if(staged.duplicate)continue;
      const expected=claimed.watch.firm_id+'/'+claimed.watch.id+'/'+staged.id+'/attachment.pdf';
      if(!uuid.test(staged.id)||staged.object_path!==expected)throw Error('Invalid file path');
      const uploaded=await fetchFn(url+'/storage/v1/object/777-legaltech-sync/'+staged.object_path,{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/pdf','x-upsert':'false'},body:bytes,signal:AbortSignal.timeout(18000)});
      if(!uploaded.ok)filesPartial=true;
     }catch(e){if(e.cancelled||e.sourceCode==='bloqueado'||e.sourceCode==='identidad')throw e;filesPartial=true;}
    }
   }
   const result=await worker('finish',{files_partial:filesPartial});lease=null;
   return reply({ok:true,status:result.status});
  }catch(error){
   if(error.cancelled)return reply({ok:false,status:'cancelado'});
   if(lease){try{const r=await worker('fail',{code:error.sourceCode||'interno',http_status:error.http||null});return reply({ok:false,status:r.status});}catch{}}
   return reply({error:'Ejecución no disponible o no completada'},lease?503:403);
  }
 };
}
