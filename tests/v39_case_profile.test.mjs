import test from'node:test';import assert from'node:assert/strict';
import{normalizeCaseProfile}from'../src/case-profile.mjs';import{createRemoteClient}from'../src/remote-client.mjs';
const profile={parties:[{name:' Persona Ficticia Álvarez ',role:'demandante',role_note:''}],amount_status:'determinada',amount:'9999999999999999.99',currency:'COP'};
const uid='11111111-1111-4111-8111-111111111111',caseId='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
test('ficha: conserva nombres e importes exactos sin convertirlos a números de JavaScript',()=>{
 const clean=normalizeCaseProfile(profile);assert.equal(clean.amount,'9999999999999999.99');assert.equal(clean.parties[0].name,'Persona Ficticia Álvarez');
 assert.equal(normalizeCaseProfile({...profile,amount:'1.2'}).amount,'1.20');
 assert.deepEqual(normalizeCaseProfile({...profile,amount_status:'indeterminada',amount:null,currency:null}),{...clean,amount_status:'indeterminada',amount:null,currency:null});
 assert.equal(normalizeCaseProfile({...profile,amount:'0'}).amount,'0.00');
});
test('ficha: rechaza decimales ambiguos, importes en estados incompatibles, duplicados y roles no admitidos',()=>{
 for(const amount of [123,'01','-1','1e4','1.001','1,50','1 000','99999999999999999'])assert.throws(()=>normalizeCaseProfile({...profile,amount}));
 assert.throws(()=>normalizeCaseProfile({...profile,amount_status:'sin_cuantia'}));assert.throws(()=>normalizeCaseProfile({...profile,currency:'XYZ'}));
 assert.throws(()=>normalizeCaseProfile({...profile,parties:[profile.parties[0],{...profile.parties[0],name:'Persona Ficticia Álvarez'}]}));
 assert.throws(()=>normalizeCaseProfile({...profile,parties:[{...profile.parties[0],role:'administrador'}]}));
 assert.throws(()=>normalizeCaseProfile({...profile,parties:[{...profile.parties[0],role:'otro'}]}));
 assert.throws(()=>normalizeCaseProfile({...profile,firm_id:uid}));
});
test('ficha remota: requiere MFA y solo envía datos de ficha, constancia y control de versión',async()=>{
 const calls=[],jwt=aal=>'header.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const c=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async(url,options={})=>{
  calls.push({url,options});let data;
  if(url.includes('/token?'))data={access_token:jwt('aal1'),user:{id:uid}};
  else if(url.endsWith('/user'))data={id:uid,factors:[{id:'factor',factor_type:'totp',status:'verified'}]};
  else if(url.endsWith('/challenge'))data={id:'challenge'};else if(url.endsWith('/verify'))data={access_token:jwt('aal2')};
  else if(url.includes('/lt6_staff?'))data=[{user_id:uid,firm_id:caseId,role:'abogado',active:true}];
  else data=JSON.parse(options.body).p_action==='get'?{case_id:caseId,versions:[]}:{completed:true,id:requestId};
  return{ok:true,status:200,json:async()=>data};
 });
 const input={case_id:caseId,request_id:requestId,previous_id:null,fingerprint:'a'.repeat(32),profile,locator:'Demanda ficticia, página 1',note:'Constancia ficticia de datos contrastados.',confirm:true};
 await assert.rejects(c.caseProfile('get',{case_id:caseId}),/MFA/);await assert.rejects(c.caseProfile('save',input),/MFA/);assert.equal(calls.length,0);
 await c.signIn('qa@example.invalid','clave-ficticia');await c.verifyMfa('123456');const n=calls.length;
 await assert.rejects(c.caseProfile('save',{...input,confirm:false}));await assert.rejects(c.caseProfile('save',{...input,profile:{...profile,amount:123}}));assert.equal(calls.length,n);
 await c.caseProfile('save',{...input,actor_id:uid,access_role:'administrador',dockets:['99999999999999999999999']});
 assert.deepEqual(JSON.parse(calls.at(-1).options.body),{p_action:'save',p_data:{...input,profile:normalizeCaseProfile(profile)}});
 await c.caseProfile('get',{case_id:caseId,firm_id:uid});assert.deepEqual(JSON.parse(calls.at(-1).options.body),{p_action:'get',p_data:{case_id:caseId}});
});
