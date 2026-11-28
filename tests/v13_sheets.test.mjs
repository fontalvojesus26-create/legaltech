import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

import {createRemoteClient} from '../src/remote-client.mjs';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey='sb_publishable_test';
const u='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',caseId='44444444-4444-4444-8444-444444444444',docId='77777777-7777-4777-8777-777777777777';
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal,sub:u,role:'authenticated'})).toString('base64url')+'.sig';
const good=Buffer.from('Contenido ficticio de prueba, exclusivamente.', 'utf8');
const metadata={id:docId,firm_id:firm,case_id:caseId,object_path:`${firm}/${caseId}/${docId}/demostracion.txt`,sha256:createHash('sha256').update(good).digest('hex'),size_bytes:good.length,mime_type:'text/plain'};
const r=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
function mockRemote(contents=good){
 const calls=[];
 const fetch=async(uri,options={})=>{
  calls.push({uri,options});
  if(uri.includes('/auth/v1/token?grant_type=password'))return r({access_token:jwt('aal1'),refresh_token:'r1',expires_in:3600,user:{id:u}});
  if(uri.includes('/auth/v1/user'))return r({id:u,email:'demo@ejemplo.test',factors:[{id:'factor1',factor_type:'totp',status:'verified'}]});
  if(uri.includes('/auth/v1/factors/factor1/challenge'))return r({id:'challenge1'});
  if(uri.includes('/auth/v1/factors/factor1/verify'))return r({access_token:jwt('aal2'),refresh_token:'r2',expires_in:3600});
  if(uri.includes('/rest/v1/lt6_staff?'))return r([{user_id:u,firm_id:firm,display_name:'Abogado ficticio',role:'abogado',active:true}]);
  if(uri.includes('/rest/v1/lt6_deadlines?'))return r([{id:docId,case_id:caseId,title:'Simulación de término',due_on:'2026-11-01',reviewed_at:null,completed_at:null}]);
  if(uri.includes('/rest/v1/lt6_documents?'))return r([metadata]);
  if(uri.includes('/storage/v1/object/authenticated/'))return {ok:true,status:200,arrayBuffer:async()=>contents.buffer.slice(contents.byteOffset,contents.byteOffset+contents.byteLength)};
  return r({error:'No existe'},404);
 };
 return {fetch,calls};
}
async function login(mock){const c=createRemoteClient({url,publishableKey},mock.fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');return c;}



const fields={documentId:docId,sha256:'a'.repeat(64),reviewId:caseId,court:'Despacho ficticio',decisionDate:'2026-10-30',instance:'primera',outcome:'Decisión ficticia',ruling:'Parte resolutiva ficticia usada solo para pruebas.',locator:'página 1',note:'Nota ficticia de verificación'};
test('ficha: rechaza fecha imposible y cotejo ausente antes de consultar',async()=>{
 const m=mockRemote(),c=createRemoteClient({url,publishableKey},m.fetch);
 await assert.rejects(c.addDecisionSheet({...fields,decisionDate:'2026-02-30'}),/Complete la ficha/);
 await assert.rejects(c.addDecisionSheet({...fields,reviewId:null}),/Complete la ficha/);
 await assert.rejects(c.addDecisionSheet(fields),/MFA/);assert.equal(m.calls.length,0);
});
test('ficha: guarda su cotejo y versión anterior sin aceptar autoría del navegador',async()=>{
 const m=mockRemote();let posted;
 const fetch=async(uri,opt)=>{if(uri.includes('/rest/v1/lt13_decision_sheets')){posted=JSON.parse(opt.body);return r([{id:docId,...posted}]);}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
 await c.addDecisionSheet({...fields,previousId:u});assert.equal(posted.review_id,caseId);assert.equal(posted.previous_id,u);assert.equal(posted.ruling,fields.ruling);assert.equal('reviewed_by' in posted,false);
});
