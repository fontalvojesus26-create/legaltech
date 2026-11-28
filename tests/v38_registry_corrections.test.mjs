import test from'node:test';import assert from'node:assert/strict';
import{createRemoteClient}from'../src/remote-client.mjs';
const uid='11111111-1111-4111-8111-111111111111',caseId='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const input={case_id:caseId,request_id:requestId,previous_id:null,fingerprint:'a'.repeat(32),court:'Juzgado ficticio',city:'Ciudad ficticia',locator:'Fuente ficticia, página 1',note:'Constancia ficticia de la corrección.',confirm:true};
function setup(){
 const calls=[],jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const client=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async(url,options={})=>{
  calls.push({url,options});let data;
  if(url.includes('/token?'))data={access_token:jwt('aal1'),user:{id:uid}};
  else if(url.endsWith('/user'))data={id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]};
  else if(url.endsWith('/challenge'))data={id:'challenge'};
  else if(url.endsWith('/verify'))data={access_token:jwt('aal2')};
  else if(url.includes('/lt6_staff?'))data=[{user_id:uid,firm_id:caseId,role:'abogado',active:true}];
  else data=JSON.parse(options.body).p_action==='history'?[]:{completed:true,id:requestId};
  return{ok:true,status:200,json:async()=>data};
 });return{calls,client};
}
test('correcciones: historial y cambios requieren MFA y los datos inválidos no se envían',async()=>{
 const m=setup();await assert.rejects(m.client.registryCorrection('history',{case_id:caseId}),/MFA/);await assert.rejects(m.client.registryCorrection('correct',input),/MFA/);assert.equal(m.calls.length,0);
 await m.client.signIn('qa@example.invalid','clave-ficticia');await m.client.verifyMfa('123456');const n=m.calls.length;
 for(const change of [{confirm:false},{court:'x'.repeat(501)},{city:'x'.repeat(181)},{locator:''},{note:'corta'},{previous_id:'bad'},{fingerprint:'bad'}])await assert.rejects(m.client.registryCorrection('correct',{...input,...change}));
 assert.equal(m.calls.length,n);
});
test('correcciones: el navegador no puede enviar radicados, identidad o permisos por esta operación',async()=>{
 const m=setup();await m.client.signIn('qa@example.invalid','clave-ficticia');await m.client.verifyMfa('123456');
 await m.client.registryCorrection('correct',{...input,dockets:['99999999999999999999999'],actor_id:uid,firm_id:uid,access_role:'administrador'});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'correct',p_data:input});
 await m.client.registryCorrection('history',{case_id:caseId,firm_id:uid});assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'history',p_data:{case_id:caseId}});
});
