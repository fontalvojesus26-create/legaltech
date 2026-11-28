import test from'node:test';import assert from'node:assert/strict';import{createRemoteClient}from'../src/remote-client.mjs';
const uid='11111111-1111-4111-8111-111111111111',caseId='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const input={case_id:caseId,request_id:requestId,previous_id:null,fingerprint:'a'.repeat(32),responsible_id:uid,procedural_state:'Estado procesal ficticio',as_of:'2026-01-05',next_step:'Revisar documento ficticio.',locator:'Actuación ficticia, página 1',note:'Constancia ficticia del estado contrastado.',confirm:true};
function setup(){
 const calls=[],jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const client=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async(url,options={})=>{
  calls.push({url,options});let data;
  if(url.includes('/token?'))data={access_token:jwt('aal1'),user:{id:uid}};
  else if(url.endsWith('/user'))data={id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]};
  else if(url.endsWith('/challenge'))data={id:'challenge'};else if(url.endsWith('/verify'))data={access_token:jwt('aal2')};
  else if(url.includes('/lt6_staff?'))data=[{user_id:uid,firm_id:caseId,role:'abogado',active:true}];
  else data=JSON.parse(options.body).p_action==='get'?{case_id:caseId,versions:[],candidates:[{user_id:uid,display_name:'Abogado ficticio'}]}:{completed:true,id:requestId};
  return{ok:true,status:200,json:async()=>data};
 });return{calls,client};
}
test('seguimiento: exige MFA y rechaza fechas inexistentes, responsables inválidos y falta de confirmación',async()=>{
 const m=setup();await assert.rejects(m.client.caseFollowup('get',{case_id:caseId}),/MFA/);await assert.rejects(m.client.caseFollowup('save',input),/MFA/);assert.equal(m.calls.length,0);
 await m.client.signIn('qa@example.invalid','clave-ficticia');await m.client.verifyMfa('123456');const n=m.calls.length;
 for(const change of [{responsible_id:'bad'},{as_of:'2026-02-30'},{procedural_state:''},{next_step:'x'.repeat(1201)},{note:'corta'},{confirm:false},{previous_id:'bad'}])await assert.rejects(m.client.caseFollowup('save',{...input,...change}));
 assert.equal(m.calls.length,n);
});
test('seguimiento: el cuerpo no puede cambiar titular, permisos o estado general del expediente',async()=>{
 const m=setup();await m.client.signIn('qa@example.invalid','clave-ficticia');await m.client.verifyMfa('123456');
 await m.client.caseFollowup('save',{...input,owner_id:uid,status:'cerrado',reserved_access:true,actor_id:caseId});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'save',p_data:input});
 const result=await m.client.caseFollowup('get',{case_id:caseId,firm_id:uid});assert.equal(result.candidates[0].user_id,uid);
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_action:'get',p_data:{case_id:caseId}});
});
