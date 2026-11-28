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




const fields={caseId,assigneeId:u,title:'Tarea ficticia de prueba',description:'Descripción ficticia',priority:'alta',dueOn:'2026-11-01',status:'pendiente',classification:'trabajo',note:'Constancia ficticia'};
test('tareas: exige MFA y rechaza fecha imposible, referencias sin reserva y versión incompleta',async()=>{
 const m=mockRemote(),c=createRemoteClient({url,publishableKey},m.fetch);
 await assert.rejects(c.saveTask(fields),/MFA/);
 await assert.rejects(c.saveTask({...fields,dueOn:'2026-02-30'}),/Complete la tarea/);
 await assert.rejects(c.saveTask({...fields,judgmentId:docId}),/Complete la tarea/);
 await assert.rejects(c.saveTask({...fields,taskId:docId}),/Complete la tarea/);
 assert.equal(m.calls.length,0);
});
test('tareas: conserva referencia de concurrencia y filtra la bandeja sin autoría del cliente',async()=>{
 const m=mockRemote();let body,filter;
 const fetch=async(uri,opt)=>{if(uri.includes('/rest/v1/lt14_task_versions')){body=JSON.parse(opt.body);return r([{id:docId,...body}]);}if(uri.includes('/rpc/lt14_list_tasks')){filter=JSON.parse(opt.body);return r([]);}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
 await c.saveTask({...fields,taskId:docId,previousId:caseId,status:'completada'});assert.equal(body.previous_id,caseId);assert.equal(body.status,'completada');assert.equal('created_by' in body,false);assert.equal('revision' in body,false);
 await c.listTasks({assigneeId:u,status:'pendiente',page:2});assert.equal(filter.p_assignee,u);assert.equal(filter.p_status,'pendiente');assert.equal(filter.p_page,2);
});
