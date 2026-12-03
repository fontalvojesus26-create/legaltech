import {portalProjectRef,projectOrigin} from './portal-target.mjs';
const authorizedUrl=projectOrigin(portalProjectRef);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let portalAccess=null;
export function getPortalAccess(){return portalAccess?{...portalAccess}:null;}
export function setPortalAccess(value){
 if(!uuid.test(value?.event_id)||!uuid.test(value?.user_id)||!Number.isFinite(Date.parse(value?.expires_at)))throw Error('Apertura del portal no válida');
 portalAccess={event_id:value.event_id,user_id:value.user_id,email:String(value.email||''),expires_at:value.expires_at};
}
export function requirePortalAccess(userId=null){
 const p=getPortalAccess();
 if(!p||Date.parse(p.expires_at)<=Date.now())throw Error('La apertura del portal venció. Recarga e ingresa nuevamente.');
 if(userId&&p.user_id!==userId)throw Error('Usa la misma cuenta con la que abriste el portal.');
 return p;
}
export function createPortalGate(config,fetchFn=fetch){
 if(config?.url!==authorizedUrl||(config.projectRef&&config.projectRef!==portalProjectRef)||!String(config.publishableKey||'').startsWith('sb_publishable_'))throw Error('Configuración del portal no válida');
 return {async open(email,password){
  if(typeof email!=='string'||!email.trim()||typeof password!=='string'||!password)throw Error('Ingresa tu correo y contraseña.');
  let token=null;
  const headers={'apikey':config.publishableKey,'Content-Type':'application/json'};
  try{
   const auth=await fetchFn(config.url+'/auth/v1/token?grant_type=password',{method:'POST',headers,body:JSON.stringify({email:email.trim(),password}),signal:AbortSignal.timeout(20000)});
   const identity=await auth.json().catch(()=>({}));
   if(!auth.ok||!identity.access_token||!uuid.test(identity.user?.id))throw Error('No fue posible validar el acceso. Revisa tus datos o inténtalo más tarde.');
   token=identity.access_token;
   const r=await fetchFn(config.url+'/rest/v1/rpc/lt21_open_portal',{method:'POST',headers:{...headers,Authorization:'Bearer '+token},body:'{}',signal:AbortSignal.timeout(20000)});
   const data=await r.json().catch(()=>({}));
   if(!r.ok||data.user_id!==identity.user.id||typeof data.body_html!=='string'||data.body_html.length<1000)throw Error('Esta cuenta no tiene acceso vigente al portal o el servicio no está disponible.');
   setPortalAccess(data);return data;
  }finally{
   // The outer layer does not retain tokens or create an internal MFA session.
   if(token)try{await fetchFn(config.url+'/auth/v1/logout?scope=local',{method:'POST',headers:{...headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});}catch{}
  }
 }};
}
export function accessDateRange(from,until){
 const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
 if(!day(from)||!day(until))throw Error('Selecciona fechas válidas.');
 const start=from+'T00:00:00-05:00',end=new Date(Date.parse(until+'T00:00:00-05:00')+86400000).toISOString();
 if(Date.parse(end)<=Date.parse(start)||Date.parse(end)-Date.parse(start)>93*86400000)throw Error('Elige un período de hasta 93 días.');
 return {from:start,until:end};
}
export function accessCsv(rows){
 const cell=v=>{const s=String(v??'');return '"'+(/^[\s]*[=+@\-]|^[\t\r\n]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';};
 const columns=['Usuario','Correo','Rol','Capa','Fecha UTC','IP de conexión','Navegador declarado','Origen de conexión','Identificador'];
 return '\uFEFF'+[columns,...rows.map(r=>[r.display_name,r.email,r.staff_role,r.stage==='portal_open'?'Portada':'Mesa de trabajo',r.occurred_at,r.ip||'No disponible',r.user_agent||'No disponible',r.connection_source,r.id])].map(r=>r.map(cell).join(',')).join('\r\n');
}
