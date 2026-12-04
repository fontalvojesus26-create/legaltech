import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInviteHandler}from '../supabase/functions/lt35-staff-invite/handler.mjs';
import {createStaffOnboarding,readStaffLink,readPastedStaffLink}from '../src/staff-onboarding.mjs';
const id='95000000-0000-4000-8000-000000000001',user='95000000-0000-4000-8000-000000000002';
const firm='95000000-0000-4000-8000-000000000003',lease='95000000-0000-4000-8000-000000000004',factor='95000000-0000-4000-8000-000000000005';
const email='administrador-ficticio@example.invalid',origin='https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co';
const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});

test('activación: el servicio rechaza origen de navegador y claves inválidas antes de consultar',async()=>{
 let calls=0;
 const handler=createStaffInviteHandler({url,serviceKey:'server-only',siteOrigin:origin,fetchFn:async()=>{calls++;throw Error('unexpected');}});
 assert.equal((await handler(new Request(url,{method:'POST',headers:{origin},body:'{}'}))).status,403);
 assert.equal((await handler(new Request(url,{method:'POST',body:JSON.stringify({request_id:id,key:'corta'})}))).status,400);
 assert.equal(calls,0);
});
test('activación: la cuenta se crea sin confirmación y el enlace manual no expone la clave de provisión',async()=>{
 let created;
 const handler=createStaffInviteHandler({url,serviceKey:'server-only',siteOrigin:origin,fetchFn:async(uri,options)=>{
  const body=JSON.parse(options.body);
  if(uri.endsWith('/lt35_staff_worker')){
   if(body.p_action==='claim')return response({id,email,firm_id:firm,lease_id:lease});
   if(body.p_action==='lookup')return response({user_id:null});
   return response({expires_at:'2026-11-04T23:00:00Z'});
  }
  if(uri.endsWith('/admin/users')){created=body;return response({id:user});}
  if(uri.endsWith('/admin/generate_link'))return response({id:user,verification_type:'invite',hashed_token:'a'.repeat(64)});
  throw Error('unexpected request');
 }});
 const key='k'.repeat(43),r=await handler(new Request(url,{method:'POST',body:JSON.stringify({request_id:id,key})}));
 const result=await r.json();
 assert.equal(r.status,200);assert.equal(created.email_confirm,false);
 assert.equal(created.app_metadata.lt35_invitation,id);assert.equal(created.app_metadata.lt35_firm,firm);
 assert.ok(new TextEncoder().encode(created.password).length<=72);
 assert.equal(result.link,origin+'/activar-equipo.html?request='+id+'#token_hash='+'a'.repeat(64));
 assert.equal(JSON.stringify(result).includes(key),false);
 assert.equal(JSON.stringify(result).includes(created.password),false);
});
test('activación: exige contraseña y MFA antes de finalizar y usa la identidad verificada',async()=>{
 const calls=[];
 const flow=createStaffOnboarding({url,publishableKey:'sb_publishable_test'},async(uri,options={})=>{
  calls.push({uri,options});
  if(uri.endsWith('/auth/v1/verify'))return response({user:{id:user,email},access_token:'initial',refresh_token:'refresh'});
  if(uri.endsWith('/lt35_staff_self'))return response(JSON.parse(options.body).p_action==='check'?{email,display_name:'Administrador ficticio',accepted:false}:{completed:true});
  if(uri.endsWith('/auth/v1/user'))return response(options.method==='PUT'?{id:user}:{id:user,factors:[]});
  if(uri.endsWith('/auth/v1/factors'))return response({id:factor,totp:{secret:'FAKESECRET',qr_code:'<svg/>'}});
  if(uri.endsWith('/challenge'))return response({id:lease});
  if(uri.endsWith('/verify'))return response({access_token:'verified-aal2',refresh_token:'new-refresh'});
  if(uri.includes('/logout'))return new Response(null,{status:204});
  throw Error('unexpected request');
 });
 const link=readStaffLink('?request='+id,'#token_hash='+'a'.repeat(64));
 await flow.verifyLink(link);
 await assert.rejects(flow.finish(),/contraseña y el autenticador/);
 await flow.savePassword('Clave ficticia para prueba!','Clave ficticia para prueba!');
 await flow.prepareMfa();
 await assert.rejects(flow.finish(),/contraseña y el autenticador/);
 await flow.verifyMfa('123456');await flow.finish();
 const finish=calls.find(c=>c.uri.endsWith('/lt35_staff_self')&&JSON.parse(c.options.body).p_action==='finish');
 assert.equal(finish.options.headers.Authorization,'Bearer verified-aal2');
 assert.equal(JSON.parse(finish.options.body).p_request_id,id);
});

test('activación: pega un enlace privado completo si el inicio de sesión pierde el fragmento',()=>{
 const token='Q'.repeat(43), valid=origin+'/activar-equipo.html?request='+id+'#token_hash='+token;
 assert.deepEqual(readPastedStaffLink('  '+valid+'  ',origin),{requestId:id,tokenHash:token});
 for(const value of [valid.split('#')[0],valid.replace('https:','http:'),valid.replace(origin,'https://attacker.example'),valid.replace('activar-equipo','index'),valid+'&token_hash='+token,valid.replace('#','&extra=x#')])
  assert.throws(()=>readPastedStaffLink(value,origin));
});
