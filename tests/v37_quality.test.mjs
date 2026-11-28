import test from 'node:test';
import assert from 'node:assert/strict';
import {createRemoteClient}from '../src/remote-client.mjs';
import {canOpenWorkspaceView}from '../src/workspace-access.mjs';
const uid='11111111-1111-4111-8111-111111111111',caseId='22222222-2222-4222-8222-222222222222',request='33333333-3333-4333-8333-333333333333';
const review={case_id:caseId,request_id:request,previous_id:null,fingerprint:'a'.repeat(32),state:'corregir_datos',locator:'Hoja ficticia, fila 1',note:'Constancia ficticia de revisión del origen.',confirm:true};
function setup(result=[]){
 const calls=[],jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const fetch=async(url,options={})=>{
  calls.push({url,options});let data;
  if(url.includes('/token?'))data={access_token:jwt('aal1'),user:{id:uid}};
  else if(url.endsWith('/user'))data={id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]};
  else if(url.endsWith('/challenge'))data={id:'challenge'};
  else if(url.endsWith('/verify'))data={access_token:jwt('aal2')};
  else if(url.includes('/lt6_staff?'))data=[{user_id:uid,firm_id:caseId,role:'abogado',active:true}];
  else data=result;
  return{ok:true,status:200,json:async()=>data};
 };
 return{calls,client:createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},fetch)};
}
async function login(m){await m.client.signIn('qa@example.invalid','clave-ficticia');await m.client.verifyMfa('123456');}
test('calidad: consultas y constancias exigen MFA y la navegación queda reservada al administrador',async()=>{
 const m=setup();
 for(const [action,data]of [['summary',{}],['list',{filter:'issues',query:'',after:null}],['detail',{case_id:caseId}],['review',review]])await assert.rejects(m.client.processQuality(action,data),/MFA/);
 assert.equal(m.calls.length,0);
 for(const role of ['abogado','auxiliar','secretaria','marketing','cliente'])assert.equal(canOpenWorkspaceView({role,active:true},{is_admin:false},'quality'),false);
 assert.equal(canOpenWorkspaceView({role:'abogado',active:true},{is_admin:true},'quality'),true);
 assert.equal(canOpenWorkspaceView({role:'abogado',active:false},{is_admin:true},'quality'),false);
});
test('calidad: envía filtros como datos y excluye identidad y permisos aportados por el navegador',async()=>{
 const m=setup();await login(m);
 await m.client.processQuality('list',{filter:'all',query:'  % , or(  ',after:caseId,actor_id:uid,firm_id:uid});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'list',p_data:{filter:'all',query:'% , or(',after:caseId}});
 const before=m.calls.length;
 for(const data of [{filter:'otra',query:''},{filter:'all',query:'',after:'invalid'},{filter:'all',query:'a'.repeat(181)}])await assert.rejects(m.client.processQuality('list',data));
 assert.equal(m.calls.length,before);
});
test('calidad: no guarda constancias incompletas ni acepta respuestas de otro expediente',async()=>{
 const m=setup({completed:true,id:request});await login(m);const before=m.calls.length;
 for(const change of [{confirm:false},{fingerprint:'bad'},{locator:''},{note:'corta'},{state:'aprobada'},{previous_id:'bad'}])await assert.rejects(m.client.processQuality('review',{...review,...change}));
 assert.equal(m.calls.length,before);
 await m.client.processQuality('review',{...review,actor_id:uid,firm_id:uid});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'review',p_data:review});
 await assert.rejects(m.client.processQuality('detail',{case_id:caseId}),/no disponible/);
 const malformed=setup({total:0});await login(malformed);await assert.rejects(malformed.client.processQuality('summary'),/no disponible/);
});
