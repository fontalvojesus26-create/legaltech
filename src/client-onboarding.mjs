import {verifyRemoteConfig}from './remote-client.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function readPrivateLink(hash){
 const p=new URLSearchParams(String(hash).replace(/^#/,'')),requestId=p.get('request'),key=p.get('key');
 if(!uuid.test(requestId)||!/^[A-Za-z0-9_-]{43}$/.test(key||'')||[...p.keys()].some(k=>!['request','key'].includes(k)))throw Error('El enlace está incompleto. Solicita uno nuevo al despacho.');
 return {requestId,key};
}
export function createClientOnboarding(rawConfig,fetchFn=fetch){
 const config=verifyRemoteConfig(rawConfig);let session=null,profile=null,requestId=null,factor=null,passwordSaved=false,finished=false;
 async function call(path,{method='POST',body,anonymous=false}={}){
  const r=await fetchFn(config.url+path,{method,headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(!anonymous&&session?{Authorization:'Bearer '+session.access_token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
  if(r.status===204)return {};const v=await r.json().catch(()=>({}));
  // A retry after a lost update response can legitimately select the password
  // already saved. Auth's exact error code confirms that choice without exposing it.
  if(!r.ok&&method==='PUT'&&path==='/auth/v1/user'&&v.code==='same_password'&&session)return {id:session.user.id};
  if(!r.ok)throw Error(path.includes('/user')&&method==='PUT'?'No se pudo guardar la contraseña. Revisa sus requisitos e inténtalo de nuevo.':path.includes('/factors/')?'No se pudo verificar el código del autenticador.':v.error||v.message||'No se completó el acceso. Solicita otro enlace si venció.');return v;
 }
 const self=action=>call('/rest/v1/rpc/lt24_link_self',{body:{p_action:action,p_request_id:requestId}});
 function clear(){session=null;profile=null;requestId=null;factor=null;passwordSaved=false;finished=false;}
 async function refresh(){
  if(!session)throw Error('Primero verifica el enlace privado.');
  if(Date.now()<session.until-60000)return;
  const r=await call('/auth/v1/token?grant_type=refresh_token',{anonymous:true,body:{refresh_token:session.refresh_token}});
  if(r.user?.id!==session.user.id||!r.access_token||!r.refresh_token)throw Error('La sesión no pudo renovarse. Solicita un nuevo enlace.');
  session={...r,until:Date.now()+(Number(r.expires_in)||300)*1000};
 }
 return {
  async verifyLink(link){
   if(session)throw Error('Ya hay una verificación en curso.');
   if(!uuid.test(link?.requestId)||!/^[A-Za-z0-9_-]{43}$/.test(link?.key||''))throw Error('Enlace privado inválido.');
   try{
    const r=await call('/functions/v1/lt24-redeem-link',{anonymous:true,body:{request_id:link.requestId,key:link.key}});
    if(r.request_id!==link.requestId||!uuid.test(r.user?.id)||!r.access_token||!r.refresh_token)throw Error('No se pudo confirmar la identidad.');
    requestId=link.requestId;session={...r,until:Date.now()+(Number(r.expires_in)||300)*1000};profile=await self('check');
    if(typeof profile.email!=='string'||profile.email.toLowerCase()!==r.user.email?.toLowerCase()||!['invite','recovery'].includes(profile.kind))throw Error('La cuenta no corresponde al enlace.');
    const user=await call('/auth/v1/user',{method:'GET'});if(user.id!==r.user.id)throw Error('Identidad discordante.');
    const verified=(user.factors||[]).filter(f=>f.status==='verified');factor=verified.find(f=>f.factor_type==='totp')?.id||null;
    if(verified.length&&!factor)throw Error('Esta cuenta usa otro autenticador. Contacta al despacho; no se retirará su segundo factor.');
    return {...profile,requiresMfa:!!factor};
   }catch(error){if(session)try{await call('/auth/v1/logout?scope=local');}catch{}clear();throw error;}
  },
  async verifyMfa(code){
   if(!factor||!/^\d{6}$/.test(code))throw Error('Introduce el código de seis dígitos de tu autenticador.');await refresh();
   const challenge=await call('/auth/v1/factors/'+encodeURIComponent(factor)+'/challenge',{body:{}});
   const r=await call('/auth/v1/factors/'+encodeURIComponent(factor)+'/verify',{body:{challenge_id:challenge.id,code}});
   if(!r.access_token||!r.refresh_token)throw Error('No se confirmó el autenticador.');
   const identity=await call('/auth/v1/user',{method:'GET'}); // Keep current identity for comparison after replacing tokens.
   const previous=session.user.id;session={...session,...r,user:session.user,until:Date.now()+(Number(r.expires_in)||300)*1000};
   const checked=await call('/auth/v1/user',{method:'GET'});if(identity.id!==previous||checked.id!==previous)throw Error('Identidad discordante.');factor=null;return true;
  },
  async savePassword(password,confirmation){
   if(factor)throw Error('Completa tu autenticador registrado.');
   if(typeof password!=='string'||password.length<12||password.length>128||password!==confirmation)throw Error('Usa entre 12 y 128 caracteres y escribe la misma contraseña en ambos campos.');
   await refresh();await self('check');const result=await call('/auth/v1/user',{method:'PUT',body:{password}});
   if(result.id!==session.user.id)throw Error('No se confirmó el cambio de contraseña.');passwordSaved=true;return true;
  },
  async finish(){
   if(!passwordSaved)throw Error('Guarda primero tu contraseña.');await refresh();
   if(!finished){const r=await self('finish');if(r.completed!==true)throw Error('No se confirmó la activación.');finished=true;}
   try{await call('/auth/v1/logout?scope=global');}catch{throw Error('El acceso quedó guardado. Pulsa Finalizar otra vez para cerrar tus sesiones antes de entrar.');}
   clear();return {completed:true};
  },
  async cancel(){try{if(session)await call('/auth/v1/logout?scope=local');}finally{clear();}},
 };
}
