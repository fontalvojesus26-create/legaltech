import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
import{createLinkHandler,digest,seal,unseal}from'../supabase/functions/lt24-client-links/handler.mjs';
import{createClientOnboarding,readPrivateLink}from'../src/client-onboarding.mjs';
import{createRemoteClient}from'../src/remote-client.mjs';
const actor='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',client='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444',user='55555555-5555-4555-8555-555555555555',lease='66666666-6666-4666-8666-666666666666',sid='77777777-7777-4777-8777-777777777777';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',siteOrigin='https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site',anonKey='sb_publishable_fake',serviceKey='server-only-unit-test-secret';
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal})).toString('base64url')+'.sig';
const response=(v,status=200)=>({ok:status<300,status,json:async()=>v});
const input={request_id:id,client_id:client,kind:'invite',email:'ensayo@legaltech-qa.test',display_name:'Destinatario de ensayo',note:'Identidad y entrega privada de ensayo',confirm_delivery:true};
const job={id,firm_id:firm,client_id:client,actor_id:actor,kind:input.kind,email:input.email,display_name:input.display_name};
const request=(body=input,headers={})=>new Request(siteOrigin+'/function',{method:'POST',headers:{Origin:siteOrigin,Authorization:'Bearer actor-jwt','Content-Type':'application/json',...headers},body:JSON.stringify(body)});
function fakeServer({denied=false,busy=false,lostCreate=false,wrongVerifiedUser=false,existingConfirmed=false}={}){
 let state='prepared',created=null,cipher=null,tokenHash=null,hash=null;const calls=[];
 const fetchFn=async(u,o)=>{calls.push({u,o});const d=o.body?JSON.parse(o.body):{};
  if(u.endsWith('/auth/v1/user'))return response({id:actor});
  if(u.endsWith('/rpc/lt24_links'))return denied?response({error:'denied'},403):response({...job,user_id:created});
  if(u.endsWith('/rpc/lt24_link_worker')){
   assert.equal(o.headers.Authorization,'Bearer '+serviceKey);const a=d.p_action,p=d.p_data;
   if(a==='claim')return response(busy?{busy:true}:state==='ready'?{...job,state,...cipher,expires_at:new Date(Date.now()+1800000).toISOString(),view_until:new Date(Date.now()+300000).toISOString()}:{state,lease_id:lease});
   if(a==='lookup')return response({user_id:created,auth_type:existingConfirmed?'recovery':'invite'});
   if(a==='bind'){assert.equal(p.user_id,created);return response({user_id:created,auth_type:existingConfirmed?'recovery':'invite'});}
   if(a==='issued'){cipher={cipher:p.cipher,iv:p.iv};hash=p.secret_hash;state='ready';return response({expires_at:new Date(Date.now()+1800000).toISOString(),view_until:new Date(Date.now()+300000).toISOString()});}
   if(a==='redeem'){if(state!=='ready'||p.secret_hash!==hash)return response({error:'no link'},403);state='redeeming';return response({...job,user_id:created,lease_id:lease,...cipher,auth_type:existingConfirmed?'recovery':'invite'});}
   if(a==='verified'){assert.equal(p.user_id,created);assert.equal(p.session_id,sid);state='awaiting_password';cipher=null;return response({verified:true});}
   if(a==='redeem_failed'){state='cancelled';cipher=null;return response({cancelled:true});}
   if(a==='release')return response({released:true});
  }
  if(u.endsWith('/auth/v1/admin/users')){assert.equal(d.email_confirm,false);assert.equal(d.app_metadata.lt24_binding_firm,firm);assert.equal(d.app_metadata.lt24_binding_client,client);created=user;if(lostCreate)throw Error('lost response');return response({id:user});}
  if(u.endsWith('/auth/v1/admin/generate_link')){assert.equal(d.type,existingConfirmed?'recovery':'invite');tokenHash='provider-token-hash-'+crypto.randomUUID();return response({id:user,hashed_token:tokenHash,verification_type:d.type});}
  if(u.endsWith('/auth/v1/verify')){assert.equal(d.token_hash,tokenHash);return response({access_token:jwt('aal1'),refresh_token:'refresh-unit-test',expires_in:3600,user:{id:wrongVerifiedUser?actor:user,email:input.email}});}
  if(u.includes('/auth/v1/logout'))return response({});
  throw Error('Unexpected mock request '+u);
 };return{fetchFn,calls,get state(){return state;},get tokenHash(){return tokenHash;},get cipher(){return cipher;},cancel(){state='cancelled';cipher=null;}};
}
const handler=(m,mode='issue')=>createLinkHandler({url,anonKey,serviceKey,siteOrigin,mode,fetchFn:m.fetchFn});
test('enlaces: genera identidad no confirmada y entrega solo secreto opaco; reintenta sin duplicar',async()=>{
 const m=fakeServer(),fn=handler(m),r=await fn(request()),v=await r.json();assert.equal(r.status,200);assert.equal(v.delivery,'manual');assert.ok(v.link.startsWith(siteOrigin+'/acceso-cliente.html#'));assert.ok(!JSON.stringify(v).includes(m.tokenHash));assert.ok(!JSON.stringify(v).includes(serviceKey));assert.equal(v.password,undefined);
 const replay=await(await fn(request())).json();assert.equal(replay.link,v.link);assert.equal(m.calls.filter(c=>c.u.endsWith('/admin/users')).length,1);assert.equal(m.calls.filter(c=>c.u.endsWith('/admin/generate_link')).length,1);assert.ok(!m.calls.some(c=>/\/invite$|\/recover$|\/otp$/.test(c.u)));
 const stored=await unseal(m.cipher,serviceKey,job);assert.equal(stored.token_hash,m.tokenHash);assert.ok(!JSON.stringify(m.cipher).includes(stored.key));
});
test('enlaces: respuesta perdida de creación se recupera por identidad reservada',async()=>{
 const m=fakeServer({lostCreate:true}),r=await handler(m)(request());assert.equal(r.status,200);assert.equal(m.calls.filter(c=>c.u.endsWith('/admin/users')).length,1);assert.ok(m.calls.some(c=>c.u.endsWith('/admin/generate_link')));
});
test('enlaces: permisos o arrendamiento bloquean toda creación administrativa',async()=>{
 for(const config of [{denied:true},{busy:true}]){const m=fakeServer(config),r=await handler(m)(request());assert.equal(r.status,config.denied?403:409);assert.ok(!m.calls.some(c=>c.u.includes('/auth/v1/admin/')));}
});
test('enlaces: canje de un uso vincula la sesión y nunca devuelve el token del proveedor',async()=>{
 const m=fakeServer(),issued=await(await handler(m)(request())).json(),link=readPrivateLink(new URL(issued.link).hash),redeem=handler(m,'redeem');
 const r=await redeem(request({request_id:link.requestId,key:link.key})),v=await r.json();assert.equal(r.status,200);assert.equal(v.user.id,user);assert.equal(m.state,'awaiting_password');assert.equal(m.cipher,null);assert.ok(!JSON.stringify(v).includes(m.tokenHash));
 assert.equal((await redeem(request({request_id:link.requestId,key:link.key}))).status,403);
});
test('enlaces: cancelación o secreto incorrecto impiden llegar a Auth verify',async()=>{
 for(const cancel of [false,true]){const m=fakeServer(),issued=await(await handler(m)(request())).json(),link=readPrivateLink(new URL(issued.link).hash);if(cancel)m.cancel();const r=await handler(m,'redeem')(request({request_id:id,key:cancel?link.key:'x'.repeat(43)}));assert.equal(r.status,403);assert.ok(!m.calls.some(c=>c.u.endsWith('/auth/v1/verify')));}
});
test('enlaces: identidad discordante cancela el canje sin entregar sesión',async()=>{
 const m=fakeServer({wrongVerifiedUser:true}),issued=await(await handler(m)(request())).json(),link=readPrivateLink(new URL(issued.link).hash),r=await handler(m,'redeem')(request({request_id:id,key:link.key}));assert.equal(r.status,403);assert.equal(m.state,'cancelled');assert.equal((await r.json()).access_token,undefined);
});
test('enlaces: cifrado y huella se atan a solicitud, firma y actor',async()=>{
 const v={key:'x'.repeat(43),token_hash:'hidden-provider-token-test'},cipher=await seal(v,serviceKey,job);assert.deepEqual(await unseal(cipher,serviceKey,job),v);for(const changed of [{...job,firm_id:user},{...job,actor_id:user},{...job,id:user}])await assert.rejects(unseal(cipher,serviceKey,changed));await assert.rejects(unseal(cipher,'wrong-key',job));assert.equal((await digest(v.key)).length,64);
});
test('enlaces: rechaza origen, método, nonce y ausencia de confirmación antes de efectos',async()=>{
 const m=fakeServer(),fn=handler(m);assert.equal((await fn(request(input,{Origin:'https://otro.test'}))).status,403);assert.equal((await fn(new Request(siteOrigin,{method:'GET'}))).status,405);assert.equal((await fn(request({...input,confirm_delivery:null}))).status,400);assert.equal((await fn(request({...input,request_id:'no'}))).status,400);assert.equal(m.calls.length,0);
});
function onboardingMock({mfa=false,finishFails=false,logoutFails=false,samePassword=false}={}){
 const calls=[];let finishCalls=0,logoutCalls=0;
 const fetchFn=async(u,o)=>{calls.push({u,o});const b=o.body?JSON.parse(o.body):{};
  if(u.endsWith('/functions/v1/lt24-redeem-link'))return response({request_id:id,access_token:jwt('aal1'),refresh_token:'r',expires_in:3600,user:{id:user,email:input.email}});
  if(u.endsWith('/rpc/lt24_link_self')){if(b.p_action==='check')return response({email:input.email,display_name:input.display_name,kind:'recovery'});if(finishFails&&++finishCalls===1)return response({error:'temporarily unavailable'},503);return response({completed:true});}
  if(u.endsWith('/auth/v1/user')&&o.method==='GET')return response({id:user,factors:mfa?[{id:lease,status:'verified',factor_type:'totp'}]:[]});
  if(u.endsWith('/challenge'))return response({id:'challenge-test'});
  if(u.endsWith('/verify'))return response({access_token:jwt('aal2'),refresh_token:'r2',expires_in:3600});
  if(u.endsWith('/auth/v1/user')&&o.method==='PUT')return samePassword?response({code:'same_password'},422):response({id:user});
  if(u.includes('/auth/v1/logout')){if(logoutFails&&++logoutCalls===1)return response({error:'retry logout'},503);return response({});}
  throw Error('Unexpected onboarding request '+u);
 };return{fetchFn,calls};
}
const config={url,publishableKey:anonKey};const link={requestId:id,key:'x'.repeat(43)};
test('incorporación: enlace válido no admite tokens, destinos ni parámetros ajenos',()=>{
 assert.deepEqual(readPrivateLink('#request='+id+'&key='+link.key),link);assert.throws(()=>readPrivateLink('#access_token=secret'));assert.throws(()=>readPrivateLink('#request='+id+'&key='+link.key+'&next=https://otro.test'));assert.throws(()=>readPrivateLink('#request='+id+'&key=short'));
});
test('incorporación: exige MFA ya registrado antes de contraseña y nunca lo elimina ni inscribe',async()=>{
 const m=onboardingMock({mfa:true}),c=createClientOnboarding(config,m.fetchFn);assert.equal((await c.verifyLink(link)).requiresMfa,true);await assert.rejects(c.savePassword('Una frase segura de ensayo','Una frase segura de ensayo'),/autenticador/);await c.verifyMfa('123456');await c.savePassword('Una frase segura de ensayo','Una frase segura de ensayo');await c.finish();assert.ok(m.calls.some(c=>c.u.endsWith('/logout?scope=global')));assert.ok(!m.calls.some(c=>c.o.method==='DELETE'||c.u.endsWith('/factors')));
});
test('incorporación: reintentar finalización no vuelve a guardar contraseña ni a crear cuenta',async()=>{
 for(const failure of [{finishFails:true},{logoutFails:true}]){const m=onboardingMock(failure),c=createClientOnboarding(config,m.fetchFn);await c.verifyLink(link);await assert.rejects(c.savePassword('short','short'),/12/);await c.savePassword('Una frase segura de ensayo','Una frase segura de ensayo');await assert.rejects(c.finish());assert.deepEqual(await c.finish(),{completed:true});assert.equal(m.calls.filter(c=>c.u.endsWith('/auth/v1/user')&&c.o.method==='PUT').length,1);await assert.rejects(c.finish(),/contraseña/);}
});
test('incorporación: respuesta perdida puede resolverse con same_password y cancelación limpia sesión local',async()=>{
 const m=onboardingMock({samePassword:true}),c=createClientOnboarding(config,m.fetchFn);await c.verifyLink(link);await c.savePassword('Una frase segura de ensayo','Una frase segura de ensayo');await c.cancel();assert.ok(m.calls.some(c=>c.u.endsWith('/logout?scope=local')));await assert.rejects(c.finish(),/contraseña/);
});
test('enlaces remotos: sin MFA no lista, cancela ni genera; no admite identidad administrativa elegida',async()=>{
 const calls=[],c=createRemoteClient(config,async(u,o)=>{calls.push({u,o});throw Error('unexpected');});await assert.rejects(c.listClientLinks(),/MFA/);await assert.rejects(c.cancelClientLink({requestId:id,note:'Constancia de ensayo'}),/MFA/);await assert.rejects(c.createClientLink({requestId:id,clientId:client,email:input.email,displayName:input.display_name,kind:'invite',note:input.note,confirmDelivery:true}),/MFA/);assert.equal(calls.length,0);
});
test('incorporación: página estática genérica, secretos solo en memoria y ninguna redirección arbitraria',()=>{
 const html=fs.readFileSync(new URL('../public/acceso-cliente.html',import.meta.url),'utf8'),ui=fs.readFileSync(new URL('../public/onboarding-ui.js',import.meta.url),'utf8');assert.ok(!html.includes('id="workspace"'));assert.match(ui,/history\.replaceState/);assert.ok(!/localStorage|sessionStorage|console\.log|innerHTML/.test(ui));assert.ok(!/location\.(href|assign)/.test(ui));
});
