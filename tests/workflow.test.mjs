import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
const here=fileURLToPath(new URL('../',import.meta.url));
const temp=mkdtempSync(path.join(os.tmpdir(),'lt777-workflow-'));
let server;
function child(script,extras={}){
 const result=spawnSync(process.execPath,[path.join(here,'src',script)],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp,...extras}});
 assert.equal(result.status,0,`${script}: ${result.stderr} ${result.stdout}`);return result.stdout;
}
async function setup(){
 child('migrate.mjs');const output=child('seed.mjs',{DEMO_SEED:'1'}),accounts={};
 for(const line of output.split('\n')){const m=line.match(/^(abogado|auxiliar|secretaria): (\S+) \/ (\S+)$/);if(m)accounts[m[1]]={email:m[2],password:m[3]};}
 server=spawn(process.execPath,[path.join(here,'src/server.mjs')],{cwd:here,env:{...process.env,LEGALTECH_DATA_DIR:temp,PORT:'0'},stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Servidor no inició')),8000);let buffer='';server.stdout.on('data',d=>{buffer+=d.toString();const match=buffer.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});server.on('exit',c=>reject(Error('Servidor terminó '+c)));});
 return {url,accounts};
}
async function login(url,credentials){const r=await fetch(url+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0],data=await r.json();return {cookie,csrf:data.csrf};}
async function req(url,sess,path,method='GET',body){const headers={'Cookie':sess.cookie};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=sess.csrf;}const r=await fetch(url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}

test('v0.2: cronología reservada, revisión, rectificación, cierre y revocación',async()=>{
 const {url,accounts}=await setup();
 try{
  const lawyer=await login(url,accounts.abogado),assistant=await login(url,accounts.auxiliar),secretary=await login(url,accounts.secretaria);
  const cases=(await req(url,lawyer,'/api/cases')).body.items,cid=cases[0].id;
  // Recepción sin acceso general: solo el receptor ve el nuevo cliente.
  const lawyerDirectory=(await req(url,secretary,'/api/lawyers')).body.items;
  const lawyerId=lawyerDirectory[0].id;
  const intake=await req(url,secretary,'/api/clients','POST',{name:'Cliente ficticio de recepción'});
  assert.equal(intake.status,201);
  assert.equal((await req(url,lawyer,'/api/clients')).body.items.some(x=>x.id===intake.body.id),false);
  assert.equal((await req(url,lawyer,`/api/clients/${intake.body.id}/assign`,'POST',{intake_lawyer_id:lawyerId})).status,404);
  assert.equal((await req(url,secretary,`/api/clients/${intake.body.id}/assign`,'POST',{intake_lawyer_id:lawyerId})).status,200);
  assert.equal((await req(url,lawyer,'/api/clients')).body.items.some(x=>x.id===intake.body.id),true);
  const opened=await req(url,lawyer,'/api/cases','POST',{client_id:intake.body.id,title:'Asunto ficticio de recepción',specialty:'disciplinario'});
  assert.equal(opened.status,201);
  assert.equal((await req(url,secretary,`/api/cases/${opened.body.id}`)).status,404);
  assert.equal((await req(url,secretary,`/api/clients/${intake.body.id}/assign`,'POST',{intake_lawyer_id:lawyerId})).status,409);
  const eventRoute=`/api/cases/${cid}/events`;
  const creation=(classification,title,extra={})=>({classification,event_type:'notificacion',title,event_date:'2026-11-02',notes:'Notificación ficticia de prueba',...extra});
  assert.equal((await req(url,lawyer,eventRoute,'POST',creation('reservado','Anotación reservada'))).status,201);
  assert.equal((await req(url,secretary,eventRoute,'POST',creation('trabajo','Sin permiso'))).status,403);
  assert.equal((await req(url,assistant,eventRoute,'POST',creation('secreto_profesional','Sin permiso'))).status,403);
  assert.equal((await req(url,secretary,eventRoute,'POST',creation('administrativo','Notificación administrativa'))).status,201);
  assert.equal((await req(url,secretary,eventRoute)).body.items.length,1);
  assert.equal((await req(url,assistant,eventRoute)).body.items.length,1);
  assert.equal((await req(url,lawyer,eventRoute)).body.items.length,2);
  assert.equal((await req(url,lawyer,eventRoute,'POST',creation('administrativo','Fecha inválida',{event_date:'2026-02-30'}))).status,400);
  const route=`/api/cases/${cid}/deadlines`,created=await req(url,secretary,route,'POST',{
    title:'Recurso ficticio',due_date:'2026-11-10',source_note:'Revisar soporte de prueba',trigger_date:'2026-11-02',notification_method:'electronica',rule_reference:'Disposición ficticia'});
  assert.equal(created.status,201);
  const t=created.body.id;
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/complete`,'POST',{completion_note:'Constancia de radicación ficticia'})).status,409);
  assert.equal((await req(url,secretary,`/api/cases/${cid}/deadlines/${t}/validate`,'POST',{validation_note:'Nota suficientemente extensa'})).status,403);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/validate`,'POST',{validation_note:'Cómputo de prueba revisado con expediente ficticio'})).status,200);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/revise`,'POST',{due_date:'2026-11-11',source_note:'Corrección debido a soporte ficticio'})).status,200);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/complete`,'POST',{completion_note:'Constancia ficticia de cierre documental'})).status,409);
  const rows=(await req(url,lawyer,route)).body.items,deadline=rows.find(x=>x.id===t);
  assert.equal(deadline.due_date,'2026-11-11');assert.equal(deadline.validated_at,null);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/validate`,'POST',{validation_note:'Nueva revisión manual con base ficticia suficiente'})).status,200);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/complete`,'POST',{completion_note:'Constancia verificable de prueba ficticia'})).status,200);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/complete`,'POST',{completion_note:'Constancia verificable de prueba ficticia'})).status,409);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/deadlines/${t}/revise`,'POST',{due_date:'2026-11-12',source_note:'Corrección no procede por haberse cerrado'})).status,409);
  const dashboard=await req(url,lawyer,'/api/dashboard');assert.equal(dashboard.status,200);
  assert.equal(typeof dashboard.body.summary.completed,'number');assert.ok(dashboard.body.summary.completed>=1);
  assert.equal((await req(url,assistant,`/api/cases/${cid}/audit`)).status,403);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/audit`)).status,200);
  const directory=(await req(url,lawyer,'/api/users')).body.items,secretaryId=directory.find(x=>x.role==='secretaria').id;
  assert.equal((await req(url,assistant,`/api/cases/${cid}/members/${secretaryId}`,'DELETE')).status,403);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/members/${secretaryId}`,'DELETE')).status,200);
  assert.equal((await req(url,secretary,eventRoute)).status,404);
  assert.equal((await req(url,secretary,route)).status,404);
  assert.equal((await req(url,secretary,'/api/dashboard')).body.summary.cases,0);
 }finally{server.kill('SIGTERM');}
});
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
