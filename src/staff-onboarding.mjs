import {verifyRemoteConfig}from './remote-client.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function readStaffLink(search,hash){
 const requestId=new URLSearchParams(search).get('request');
 const values=new URLSearchParams(String(hash).replace(/^#/,''));
 const tokenHash=values.get('token_hash');
 if(!uuid.test(requestId)||!/^[A-Za-z0-9_-]{30,200}$/.test(tokenHash||'')
  ||[...values.keys()].some(key=>key!=='token_hash'))throw Error('El enlace está incompleto o vencido. Solicita una nueva activación.');
 return {requestId,tokenHash};
}

export function readPastedStaffLink(value,siteOrigin){
 let url;
 try{url=new URL(typeof value==='string'&&value.length<=1600?value.trim():'');}
 catch{throw Error('Pega el enlace completo que recibiste por correo.');}
 if(url.protocol!=='https:'||url.origin!==siteOrigin||url.username||url.password||url.pathname!=='/activar-equipo.html')
  throw Error('El enlace no pertenece a este portal de activación.');
 if([...url.searchParams.keys()].join(',')!=='request'||[...new URLSearchParams(url.hash.slice(1)).keys()].join(',')!=='token_hash')
  throw Error('Pega el enlace completo, incluido el tramo final.');
 return readStaffLink(url.search,url.hash);
}

export function createStaffOnboarding(rawConfig,fetchFn=fetch){
 const config=verifyRemoteConfig(rawConfig);
 let session=null,requestId=null,profile=null,factor=null,passwordSaved=false,verified=false,finished=false;
 async function call(path,{method='POST',body,anonymous=false}={}){
  const r=await fetchFn(config.url+path,{method,headers:{apikey:config.publishableKey,'Content-Type':'application/json',
   ...(!anonymous&&session?{Authorization:'Bearer '+session.access_token}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  if(r.status===204)return {};
  const value=await r.json().catch(()=>({}));
  if(!r.ok&&path==='/auth/v1/user'&&method==='PUT'&&value.code==='same_password'&&session)return {id:session.user.id};
  if(!r.ok)throw Error(path.includes('/factors/')?'No se pudo verificar o configurar el autenticador.':
   method==='PUT'?'No se guardó la contraseña. Revisa sus requisitos.':'La activación no está disponible. Solicita un nuevo enlace si venció.');
  return value;
 }
 const self=action=>call('/rest/v1/rpc/lt35_staff_self',{body:{p_action:action,p_request_id:requestId}});
 return {
  async verifyLink(link){
   if(session)throw Error('La activación ya está en curso.');
   const value=await call('/auth/v1/verify',{anonymous:true,body:{type:'invite',token_hash:link.tokenHash}});
   if(!uuid.test(value.user?.id)||!value.access_token||!value.refresh_token)throw Error('No se confirmó la cuenta.');
   session=value;requestId=link.requestId;
   try{
    profile=await self('check');
    if(profile.email!==session.user.email?.toLowerCase())throw Error('Identidad discordante.');
    return profile;
   }catch(error){
    try{await call('/auth/v1/logout?scope=local');}catch{}
    session=null;throw error;
   }
  },
  async savePassword(password,confirmation){
   if(!profile||typeof password!=='string'||password.length<12||password.length>72||password!==confirmation)throw Error('Usa entre 12 y 72 caracteres y repite la misma contraseña.');
   if(new TextEncoder().encode(password).length>72)throw Error('La contraseña es demasiado larga. Usa una frase más corta.');
   await self('check');
   const result=await call('/auth/v1/user',{method:'PUT',body:{password}});
   if(result.id!==session.user.id)throw Error('Identidad discordante.');
   passwordSaved=true;
  },
  async prepareMfa(){
   if(!passwordSaved)throw Error('Establece primero tu contraseña.');
   if(factor)return factor;
   const user=await call('/auth/v1/user',{method:'GET'});
   if(user.id!==session.user.id)throw Error('Identidad discordante.');
   const factors=user.factors||[];
   const existing=factors.find(f=>f.status==='verified'&&f.factor_type==='totp');
   if(existing){factor={id:existing.id,existing:true};return factor;}
   if(factors.some(f=>f.status==='verified'))throw Error('La cuenta utiliza otro autenticador. Solicita asistencia.');
   for(const pending of factors.filter(f=>f.status==='unverified'&&f.factor_type==='totp')){
    await call('/auth/v1/factors/'+encodeURIComponent(pending.id),{method:'DELETE'});
   }
   const created=await call('/auth/v1/factors',{body:{factor_type:'totp',friendly_name:'777 Legaltech · Administración'}});
   if(!uuid.test(created.id)||typeof created.totp?.secret!=='string'||typeof created.totp?.qr_code!=='string')throw Error('No se pudo preparar el autenticador.');
   factor={id:created.id,existing:false,secret:created.totp.secret,qrCode:created.totp.qr_code};
   return factor;
  },
  async verifyMfa(code){
   if(!factor||!/^\d{6}$/.test(code))throw Error('Introduce el código de seis dígitos de tu autenticador.');
   const challenge=await call('/auth/v1/factors/'+encodeURIComponent(factor.id)+'/challenge',{body:{}});
   const result=await call('/auth/v1/factors/'+encodeURIComponent(factor.id)+'/verify',{body:{challenge_id:challenge.id,code}});
   if(!result.access_token||!result.refresh_token)throw Error('No se confirmó el autenticador.');
   session={...session,...result,user:session.user};
   verified=true;factor=null;
  },
  async finish(){
   if(!passwordSaved||!verified)throw Error('Completa la contraseña y el autenticador.');
   if(!finished){
    const result=await self('finish');
    if(result.completed!==true)throw Error('No se confirmó la activación.');
    finished=true;
   }
   await call('/auth/v1/logout?scope=global');
   session=null;profile=null;factor=null;
   return {completed:true};
  }
 };
}
