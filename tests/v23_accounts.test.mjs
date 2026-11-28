import test from'node:test';import assert from'node:assert/strict';
import{createHandler,encryptCredential,decryptCredential}from'../supabase/functions/lt23-test-client/handler.mjs';
import{createRemoteClient}from'../src/remote-client.mjs';import{canOpenWorkspaceView}from'../src/workspace-access.mjs';
const uid='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',clientId='33333333-3333-4333-8333-333333333333',jobId='44444444-4444-4444-8444-444444444444',userId='55555555-5555-4555-8555-555555555555',lease='66666666-6666-4666-8666-666666666666';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',origin='https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site',anonKey='sb_publishable_fake_test',serviceKey='server-only-service-test-key';
const input={request_id:jobId,client_id:clientId,display_name:'Cliente de ensayo',note:'Creación de prueba autorizada',confirm_test:true};
const job={id:jobId,firm_id:firm,client_id:clientId,actor_id:uid,email:'cliente.'+jobId.replaceAll('-','')+'@777legaltech.example.invalid',display_name:input.display_name};
const response=(value,status=200)=>({ok:status<300,status,json:async()=>value});
const request=(body=input,headers={})=>new Request(origin+'/functions/v1/lt23-test-client',{method:'POST',headers:{Origin:origin,Authorization:'Bearer user-jwt-test','Content-Type':'application/json',...headers},body:JSON.stringify(body)});
function fakeServer({denied=false,busy=false,lostResponse=false}={}){
 const calls=[];let cipher=null,created=null,state='prepared',createdPassword=null;
 const fetchFn=async(u,o)=>{calls.push({u,o});const body=o.body?JSON.parse(o.body):{};
  if(u.endsWith('/auth/v1/user'))return response({id:uid});
  if(u.endsWith('/rpc/lt23_accounts'))return denied?response({message:'denied'},403):response({...job,state,user_id:created});
  if(u.endsWith('/rpc/lt23_account_worker')){assert.equal(o.headers.Authorization,'Bearer '+serviceKey);const {p_action:a,p_data:d}=body;assert.equal(d.actor_id,uid);
   if(a==='claim')return response(busy?{busy:true}:state==='created'?{state,email:job.email,user_id:created,...cipher,credential_expires_at:new Date(Date.now()+900000).toISOString()}:{state:'processing',lease_id:lease,...cipher});
   if(a==='save_credential'){cipher={credential_cipher:d.credential_cipher,credential_iv:d.credential_iv};return response(cipher);}
   if(a==='lookup')return response({user_id:created});
   if(a==='complete'){assert.equal(d.user_id,created);state='created';return response({state,user_id:created,credential_expires_at:new Date(Date.now()+900000).toISOString()});}
   if(a==='release'){state='prepared';return response({released:true});}
  }
  if(u.endsWith('/auth/v1/admin/users')){assert.equal(o.headers.Authorization,'Bearer '+serviceKey);assert.equal(body.email,job.email);assert.equal(body.email_confirm,true);assert.equal(body.phone,undefined);created=userId;createdPassword=body.password;if(lostResponse)throw Error('Respuesta de creación perdida');return response({id:created});}
  throw Error('Unexpected fake request: '+u);
 };return{fetchFn,calls,get cipher(){return cipher;},get password(){return createdPassword;}};
}
const handler=m=>createHandler({url,anonKey,serviceKey,allowedOrigins:[origin],fetchFn:m.fetchFn});
test('cuentas: el servicio crea una sola cuenta reservada y recupera el mismo acceso en un reintento',async()=>{
 const m=fakeServer(),fn=handler(m);const r=await fn(request()),value=await r.json();assert.equal(r.status,200);assert.equal(value.user_id,userId);assert.equal(value.password,m.password);assert.ok(value.password.length>40);assert.ok(!JSON.stringify(m.cipher).includes(value.password));
 const again=await(await fn(request())).json();assert.equal(again.already_created,true);assert.equal(again.password,value.password);assert.equal(m.calls.filter(c=>c.u.endsWith('/auth/v1/admin/users')).length,1);
 const publicCall=m.calls.find(c=>c.u.endsWith('/rpc/lt23_accounts'));assert.equal(publicCall.o.headers.Authorization,'Bearer user-jwt-test');assert.equal(publicCall.o.headers.apikey,anonKey);
});
test('cuentas: una respuesta perdida de Auth se resuelve buscando la cuenta, sin otra creación',async()=>{
 const m=fakeServer({lostResponse:true}),r=await handler(m)(request()),value=await r.json();assert.equal(r.status,200);assert.equal(value.password,m.password);assert.equal(m.calls.filter(c=>c.u.endsWith('/auth/v1/admin/users')).length,1);assert.ok(m.calls.some(c=>c.o.body&&JSON.parse(c.o.body).p_action==='complete'));
});
test('cuentas: autorización denegada o trabajo ocupado no usan la API administrativa',async()=>{
 for(const config of [{denied:true},{busy:true}]){const m=fakeServer(config),r=await handler(m)(request());assert.equal(r.status,config.denied?403:409);assert.equal(m.calls.some(c=>c.u.endsWith('/auth/v1/admin/users')),false);}
});
test('cuentas: CORS, método, ausencia de sesión y confirmación inválida se rechazan antes de crear',async()=>{
 const m=fakeServer(),fn=handler(m);assert.equal((await fn(request(input,{Origin:'https://example.invalid'}))).status,403);assert.equal((await fn(new Request(origin,{method:'GET'}))).status,405);assert.equal((await fn(new Request(origin,{method:'POST',body:'{}'}))).status,401);assert.equal((await fn(request({...input,confirm_test:false}))).status,400);assert.equal(m.calls.length,0);
});
test('cuentas: el cifrado está vinculado a solicitud, firma y actor; alteraciones no descifran',async()=>{
 const secret='Contraseña de prueba suficientemente larga 123!',encrypted=await encryptCredential(secret,serviceKey,job);assert.equal(await decryptCredential(encrypted,serviceKey,job),secret);
 await assert.rejects(decryptCredential(encrypted,serviceKey,{...job,firm_id:uid}));await assert.rejects(decryptCredential(encrypted,'otra-clave-de-servidor',job));assert.equal(await decryptCredential({credential_cipher:null,credential_iv:null},serviceKey,job),null);
});
test('cuentas: el listado exige MFA y la creación de prueba retirada no envía solicitudes',async()=>{
 const calls=[];const jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const fetch=async(u,o={})=>{calls.push({u,o});if(u.includes('/token?'))return response({access_token:jwt('aal1'),user:{id:uid}});if(u.endsWith('/user'))return response({id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]});if(u.endsWith('/challenge'))return response({id:'challenge'});if(u.endsWith('/verify'))return response({access_token:jwt('aal2')});if(u.includes('/lt6_staff?'))return response([{user_id:uid,firm_id:firm,role:'abogado',active:true}]);if(u.endsWith('/functions/v1/lt23-test-client'))return response({request_id:jobId,user_id:userId,email:job.email,password:'a'.repeat(40),credential_expires_at:new Date(Date.now()+900000).toISOString()});return response([]);};
 const c=createRemoteClient({url,publishableKey:anonKey},fetch);await assert.rejects(c.listClientAccesses(),/MFA/);await assert.rejects(c.createTestClientAccess({requestId:jobId,clientId,displayName:input.display_name,note:input.note,confirmTest:true}),/retirada/);assert.equal(calls.length,0);
 await c.signIn('qa@example.invalid','ficticia');await c.verifyMfa('123456');const before=calls.length;await assert.rejects(c.createTestClientAccess({requestId:jobId,clientId,displayName:input.display_name,note:input.note,confirmTest:true,actor_id:firm,serviceKey:'forbidden'}),/retirada/);assert.equal(calls.length,before);
});
test('cuentas: la navegación está reservada al administrador y queda cerrada a Marketing y clientes',()=>{
 assert.equal(canOpenWorkspaceView({active:true,role:'abogado'},{is_admin:true},'accounts'),true);for(const role of ['abogado','auxiliar','secretaria','marketing','cliente'])assert.equal(canOpenWorkspaceView({active:true,role},{is_admin:false},'accounts'),false);
});
