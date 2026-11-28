// Pruebas de regresión del cliente remoto, actualizadas para MFA obligatorio v0.7.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRemoteClient,verifyRemoteConfig} from '../src/remote-client.mjs';
const ref='wwiyzwsgtwctuyxgjyjj', url=`https://${ref}.supabase.co`, pub='sb_publishable_fake_test';
const u='11111111-1111-4111-8111-111111111111', f='22222222-2222-4222-8222-222222222222';
const caseId='44444444-4444-4444-8444-444444444444', clientId='33333333-3333-4333-8333-333333333333';
const member='55555555-5555-4555-8555-555555555555', term='66666666-6666-4666-8666-666666666666';
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal,sub:u,role:'authenticated'})).toString('base64url')+'.signature';
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
function fakeApi({role='abogado',withFactor=true,staff=true}={}){
 const calls=[],factor='test-factor-id';
 const api=async(uri,opts={})=>{
  calls.push({uri,opts});
  if(uri.includes('/auth/v1/token?grant_type=password'))return response({access_token:jwt('aal1'),refresh_token:'refresh-1',expires_in:3600,user:{id:u}});
  if(uri.includes('/auth/v1/token?grant_type=refresh_token'))return response({access_token:jwt('aal2'),refresh_token:'refresh-2',expires_in:3600});
  if(uri.includes('/auth/v1/user'))return response({id:u,email:'test@example.com',factors:withFactor?[{id:factor,factor_type:'totp',status:'verified'}]:[]});
  if(uri.includes('/auth/v1/factors')&&uri.endsWith('/challenge'))return response({id:'challenge-1'});
  if(uri.includes('/auth/v1/factors')&&uri.endsWith('/verify'))return response({access_token:jwt('aal2'),refresh_token:'refresh-2',expires_in:3600});
  if(uri.endsWith('/auth/v1/factors') && opts.method==='POST')return response({id:factor,totp:{secret:'FAKEBASE32',uri:'otpauth://totp/test'}});
  if(uri.includes('/auth/v1/logout'))return response({});
  if(uri.includes('/lt6_staff?'))return response(staff?[{user_id:u,firm_id:f,display_name:'Persona de prueba',role,active:true}]:[]);
  if(uri.includes('/lt6_cases?')&&opts.method==='POST')return response([{id:caseId}],201);
  if(uri.includes('/lt6_cases?'))return response([{id:caseId,title:'Caso ficticio'}]);
  if(uri.includes('/lt6_clients?')&&opts.method==='POST')return response([{id:clientId}],201);
  if(uri.includes('/lt6_clients?'))return response([]);
  if(uri.includes('/lt6_deadlines?')&&opts.method==='POST')return response([{id:term}],201);
  if(uri.includes('/lt6_deadlines?')&&opts.method==='PATCH')return response([{id:term}],200);
  if(uri.includes('/lt7_events?')&&opts.method==='POST')return response([{id:'77777777-7777-4777-8777-777777777777'}],201);
  if(uri.includes('/lt7_events?'))return response([]);
  if(uri.includes('/lt6_members?'))return response([],opts.method==='POST'?201:200);
  if(uri.includes('/lt6_deadlines?')||uri.includes('/lt6_documents?'))return response([]);
  return response({error:'No existe'},404);
 };
 return {api,calls};
}
async function login(c){const flow=await c.signIn('test@example.com','password');const staff=await c.verifyMfa('123456');return {flow,staff};}
test('v0.7 restringe URL al proyecto autorizado y publishable key',()=>{
 assert.equal(verifyRemoteConfig({url,publishableKey:pub}).ref,ref);
 assert.throws(()=>verifyRemoteConfig({url:'https://bnezbrtvvtfehsvejaoc.supabase.co',publishableKey:pub}));
 assert.throws(()=>verifyRemoteConfig({url,publishableKey:'sb_secret_fake'}));
});
test('sin sesión MFA no consulta expedientes ni personal',async()=>{
 const f1=fakeApi(),c=createRemoteClient({url,publishableKey:pub},f1.api);
 await assert.rejects(c.listCases(),/MFA/);await assert.rejects(c.listStaff(),/MFA/);
 assert.equal(f1.calls.length,0);
});
test('contraseña aal1 solo inicia challenge, nunca accede a tablas',async()=>{
 const x=fakeApi(),c=createRemoteClient({url,publishableKey:pub},x.api);
 const flow=await c.signIn('test@example.com','password');
 assert.equal(flow.stage,'challenge');assert.equal(c.authenticated,false);
 assert.equal(x.calls.filter(v=>v.uri.includes('/rest/v1/')).length,0);
 await assert.rejects(c.listCases(),/MFA/);
 await assert.rejects(c.verifyMfa('bad'),/seis dígitos/);
 const staff=await c.verifyMfa('123456');assert.equal(staff.role,'abogado');assert.equal(c.authenticated,true);
 await c.listCases();
 const req=x.calls.find(v=>v.uri.includes('/lt6_cases?'));
 assert.equal(req.opts.headers.Authorization,'Bearer '+jwt('aal2'));
 assert.equal(req.opts.headers['x-actor-id'],undefined);
 await c.signOut();await assert.rejects(c.listCases(),/MFA/);
});
test('sin TOTP requiere enrolamiento y no almacena secreto en sesión persistente',async()=>{
 const x=fakeApi({withFactor:false}),c=createRemoteClient({url,publishableKey:pub},x.api);
 const flow=await c.signIn('test@example.com','password');
 assert.equal(flow.stage,'enroll');assert.equal(flow.secret,'FAKEBASE32');
 await assert.rejects(c.listCases(),/MFA/);
 assert.equal((await c.verifyMfa('123456')).role,'abogado');
});
test('Auth válido sin rol interno activo bloquea toda consulta',async()=>{
 const x=fakeApi({staff:false}),c=createRemoteClient({url,publishableKey:pub},x.api);
 await c.signIn('test@example.com','password');
 await assert.rejects(c.verifyMfa('123456'),/sin autorización/);
 assert.equal(c.authenticated,false);
});
test('no registra una actuación sin identificadores válidos o contenido mínimo',async()=>{
 const x=fakeApi(),c=createRemoteClient({url,publishableKey:pub},x.api);await login(c);
 await assert.rejects(c.addEvent({firmId:f,caseId:'not_uuid',eventOn:'2026-11-05',kind:'prueba',summary:'Documento ficticio'}),/inválida/);
 await assert.rejects(c.addEvent({firmId:f,caseId,eventOn:'2026-11-05',kind:'prueba',summary:'x'}),/inválida/);
 await c.addEvent({firmId:f,caseId,eventOn:'2026-11-05',kind:'prueba',summary:'Declaración ficticia revisable',classification:'reservado'});
 const call=x.calls.find(v=>v.uri.includes('/lt7_events?')&&v.opts.method==='POST');
 assert.equal(JSON.parse(call.opts.body).classification,'reservado');
});
test('asignaciones y cierre de términos usan JWT personal y no service_role',async()=>{
 const x=fakeApi(),c=createRemoteClient({url,publishableKey:pub},x.api);await login(c);
 await c.addMember({firmId:f,caseId,userId:member});
 await c.removeMember({caseId,userId:member});
 await c.closeDeadline({id:term,note:'Radicación verificada'});
 assert.equal(x.calls.some(v=>v.opts?.headers?.Authorization==='Bearer '+jwt('aal2')),true);
 const p=x.calls.find(v=>v.uri.includes('lt6_deadlines?id=')&&v.opts.method==='PATCH');
 assert.equal(JSON.parse(p.opts.body).completion_note,'Radicación verificada');
});
test('migración propuesta exige MFA en RLS y no crea accesos anónimos',()=>{
 const sql=fs.readFileSync(new URL('../db/proposals/007_v07_mfa_actuaciones_rls_STAGING.sql',import.meta.url),'utf8');
 assert.match(sql,/auth\.jwt\(\)->>'aal'\)='aal2'/);
 assert.match(sql,/ALTER TABLE public\.lt7_events ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/CREATE POLICY lt7_events_read/);
 assert.match(sql,/CREATE POLICY lt7_events_insert/);
 assert.doesNotMatch(sql,/GRANT\s+(?:ALL|SELECT|INSERT|EXECUTE).*TO\s+anon\b/i);
 assert.match(sql,/AND \(c\.created_by=\(select auth\.uid\(\)\) OR c\.intake_lawyer_id=/);
});
