import {monthRange,monthGrid,shiftMonth,isIsoDay} from '../src/agenda-calendar.mjs';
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





test('calendario: febrero bisiesto, lunes inicial, diciembre y fechas imposibles',()=>{
 assert.deepEqual(monthRange('2028-02'),{from:'2028-02-01',to:'2028-02-29'});assert.equal(monthGrid('2028-02').length,42);assert.equal(new Date(monthGrid('2028-02')[0].day+'T00:00:00Z').getUTCDay(),1);
 assert.equal(monthGrid('2028-02').filter(d=>d.inMonth).length,29);assert.equal(shiftMonth('2026-12',1),'2027-01');assert.equal(shiftMonth('2026-01',-1),'2025-12');assert.equal(isIsoDay('2026-02-30'),false);assert.throws(()=>monthRange('2026-13'),/Mes inválido/);
});
test('agenda: MFA obligatorio y fechas/filtros inválidos no consultan',async()=>{
 const m=mockRemote(),c=createRemoteClient({url,publishableKey},m.fetch);
 await assert.rejects(c.getAgendaSummary({from:'2026-10-01',to:'2026-10-31'}),/MFA/);
 await assert.rejects(c.listAgenda({from:'2026-02-30',to:'2026-03-01'}),/inválida/);
 await assert.rejects(c.listAgenda({from:'2026-10-31',to:'2026-10-01'}),/inválida/);assert.equal(m.calls.length,0);
});
test('agenda: filtros de periodo, expediente, alcance y página viajan como datos',async()=>{
 const m=mockRemote();let body;
 const fetch=async(uri,opt)=>{if(uri.includes('/rpc/lt15_agenda_list')){body=JSON.parse(opt.body);return r([]);}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
 await c.listAgenda({from:'2026-10-01',to:'2026-10-31',caseId,kind:'termino',mine:false,scope:'unreviewed',page:1});assert.equal(body.p_case,caseId);assert.equal(body.p_mine,false);assert.equal(body.p_scope,'unreviewed');assert.equal(body.p_page,1);
});
