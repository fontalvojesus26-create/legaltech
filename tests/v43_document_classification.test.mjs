// Offline HTTP stubs only. No network requests or production records are created.
import test from'node:test';import assert from'node:assert/strict';import{createRemoteClient}from'../src/remote-client.mjs';
const uid='11111111-1111-4111-8111-111111111111',docId='8c8886aa-4389-5396-9e31-accd46947585',requestId='33333333-3333-4333-8333-333333333333';
const input={document_id:docId,request_id:requestId,previous_id:null,fingerprint:'a'.repeat(32),document_kind:'auto',match_status:'pendiente_cotejo',locator:'Página 1',note:'Constancia usada únicamente en la prueba local.',confirm:true};
function setup(){
 const calls=[],jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';let response={completed:true,id:requestId};
 const client=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async(url,options={})=>{
  calls.push({url,options});let data;
  if(url.includes('/token?'))data={access_token:jwt('aal1'),user:{id:uid}};
  else if(url.endsWith('/user'))data={id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]};
  else if(url.endsWith('/challenge'))data={id:'challenge'};else if(url.endsWith('/verify'))data={access_token:jwt('aal2')};
  else if(url.includes('/lt6_staff?'))data=[{user_id:uid,firm_id:uid,role:'abogado',active:true}];else data=response;
  return{ok:true,status:200,json:async()=>data};
 });return{calls,client,setResponse(value){response=value;}};
}
async function login(m){await m.client.signIn('qa@example.invalid','offline-only');await m.client.verifyMfa('123456');}
test('clasificación: sin MFA no consulta ni guarda; rechaza cambios incompletos antes de enviar',async()=>{
 const m=setup();await assert.rejects(m.client.documentClassification('get',{document_id:docId}),/MFA/);await assert.rejects(m.client.documentClassification('save',input),/MFA/);assert.equal(m.calls.length,0);
 await login(m);const before=m.calls.length;
 for(const change of [{document_id:'bad'},{document_kind:'fallo_aprobado'},{match_status:'verificado'},{fingerprint:'bad'},{previous_id:'bad'},{confirm:false},{locator:''},{note:'breve'}])await assert.rejects(m.client.documentClassification('save',{...input,...change}));
 assert.equal(m.calls.length,before);
});
test('clasificación: el navegador no puede cambiar archivo, radicado, actor, firma ni cotejo',async()=>{
 const m=setup();await login(m);
 await m.client.documentClassification('save',{...input,actor_id:uid,firm_id:uid,source_docket:'99999999999999999999999',sha256:'0'.repeat(64),case_id:uid,review_state:'cotejada'});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'save',p_data:input});
});
test('clasificación: no acepta confirmaciones de otra solicitud ni estados incompletos del servidor',async()=>{
 const m=setup();await login(m);m.setResponse({completed:true,id:uid});await assert.rejects(m.client.documentClassification('save',input),/confirmó/);
 m.setResponse({document:{id:docId,case_id:uid},fingerprint:'a'.repeat(32),versions:[]});await assert.rejects(m.client.documentClassification('get',{document_id:docId}),/disponible/);
});
