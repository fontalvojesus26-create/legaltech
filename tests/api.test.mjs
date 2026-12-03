import { fileURLToPath } from 'node:url';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
const here=fileURLToPath(new URL('../',import.meta.url));
const temp=mkdtempSync(path.join(os.tmpdir(),'legaltech777-'));
let server;
async function runChild(script,additional={}){
 const r=spawnSync(process.execPath,[path.join(here,'src',script)],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp,...additional}});
 if(r.status!==0)throw Error(`Error ${script}: ${r.stderr}\n${r.stdout}`);
 return r.stdout;
}
async function boot(){
 await runChild('migrate.mjs');
 const lines=(await runChild('seed.mjs',{DEMO_SEED:'1'})).split('\n');
 const accounts={};
 for(const line of lines){const m=line.match(/^(abogado|auxiliar|secretaria): (\S+) \/ (\S+)$/);if(m)accounts[m[1]]={email:m[2],password:m[3]};}
 server=spawn(process.execPath,[path.join(here,'src/server.mjs')],{cwd:here,env:{...process.env,LEGALTECH_DATA_DIR:temp,PORT:'0'},stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{
  let out='';const timer=setTimeout(()=>reject(Error('Timeout servidor: '+out)),8000);
  server.stdout.on('data',chunk=>{out+=chunk.toString();const m=out.match(/http:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);resolve(m[0]);}});
  server.on('exit',code=>{clearTimeout(timer);reject(Error('Servidor terminó: '+code));});
 });
 return {accounts,url};
}
async function login(url,credentials){
 const r=await fetch(url+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});
 assert.equal(r.status,200,await r.text().catch(()=>''));
 const cookie=r.headers.get('set-cookie').split(';')[0];
 const me=await fetch(url+'/api/me',{headers:{Cookie:cookie}});assert.equal(me.status,200);
 const data=await me.json();return {cookie,csrf:data.csrf,role:data.user.role};
}
async function request(url,sess,endpoint,method='GET',body){
 const headers={Cookie:sess.cookie};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=sess.csrf;}
 const response=await fetch(url+endpoint,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const ct=response.headers.get('content-type')||'';
 const data=ct.includes('application/json')?await response.json():await response.arrayBuffer();
 return {status:response.status,data};
}
test('API: sesiones, aislamiento por caso, documentos y validación por abogado',async()=>{
 const {accounts,url}=await boot();
 try{
  const lawyer=await login(url,accounts.abogado),assistant=await login(url,accounts.auxiliar),secretary=await login(url,accounts.secretaria);
  const listing=await request(url,lawyer,'/api/cases');assert.equal(listing.status,200);
  const c1=listing.data.items[0].id;
  const pdf=Buffer.from('%PDF-1.7\nDocumento de prueba ficticio\n').toString('base64');
  const uploaded=await request(url,lawyer,`/api/cases/${c1}/documents`,'POST',{
   title:'Reservado de prueba',classification:'reservado',filename:'ejemplo.pdf',base64:pdf});
  assert.equal(uploaded.status,201);const docId=uploaded.data.id;
  const original=Buffer.from(pdf,'base64');
  assert.equal(uploaded.data.sha256,createHash('sha256').update(original).digest('hex'));
  assert.equal(uploaded.data.size_bytes,original.length);
  const visibleSec=await request(url,secretary,`/api/cases/${c1}/documents`);
  assert.equal(visibleSec.status,200);assert.equal(visibleSec.data.items.length,0);
  assert.equal((await request(url,secretary,`/api/cases/${c1}/documents/${docId}/download`)).status,403);
  assert.equal((await request(url,assistant,`/api/cases/${c1}/documents/${docId}/download`)).status,403);
  const download_lawyer=await request(url,lawyer,`/api/cases/${c1}/documents/${docId}/download`);
  assert.equal(download_lawyer.status,200);
  assert.deepEqual(Buffer.from(download_lawyer.data),original);
  const deniedUpload=await request(url,assistant,`/api/cases/${c1}/documents`,'POST',{
    title:'Intento prohibido',classification:'reservado',filename:'f.pdf',base64:pdf});
  assert.equal(deniedUpload.status,403);
  const directory=await request(url,lawyer,'/api/users');
  const assistantId=directory.data.items.find(u=>u.role==='auxiliar').id;
  const delegated=await request(url,lawyer,`/api/cases/${c1}/members`,'POST',{user_id:assistantId,reserved_access:true});
  assert.equal(delegated.status,200);
  const download_assistant=await request(url,assistant,`/api/cases/${c1}/documents/${docId}/download`);
  assert.equal(download_assistant.status,200);
  assert.deepEqual(Buffer.from(download_assistant.data),original);
  assert.equal((await request(url,secretary,`/api/cases/${c1}/documents/${docId}/download`)).status,403);
  const created=await request(url,secretary,`/api/cases/${c1}/deadlines`,'POST',{
    title:'Fecha de prueba',due_date:'2026-11-09',source_note:'Propuesta sin verificación jurídica'});
  assert.equal(created.status,201);
  const validationPath=`/api/cases/${c1}/deadlines/${created.data.id}/validate`;
  assert.equal((await request(url,secretary,validationPath,'POST',{validation_note:'Revisada manualmente conforme a regla'})).status,403);
  assert.equal((await request(url,assistant,validationPath,'POST',{validation_note:'Revisada manualmente conforme a regla'})).status,403);
  assert.equal((await request(url,lawyer,validationPath,'POST',{validation_note:'Revisión ficticia de método de cómputo'})).status,200);
  assert.equal((await request(url,assistant,`/api/cases/${c1}/members`,'POST',{user_id:'not-allowed'})).status,403);
  assert.equal((await request(url,secretary,'/api/cases','POST',{title:'No permitido'})).status,403);
  const missingCsrf=await fetch(url+`/api/cases/${c1}/deadlines`,{method:'POST',headers:{Cookie:secretary.cookie,'Content-Type':'application/json'},body:'{}'});
  assert.equal(missingCsrf.status,403);
  const cl=await request(url,lawyer,'/api/clients','POST',{name:'Cliente ficticio adicional'});assert.equal(cl.status,201);
  const newCase=await request(url,lawyer,'/api/cases','POST',{title:'Asunto privado de prueba',client_id:cl.data.id,specialty:'constitucional'});assert.equal(newCase.status,201);
  const c2=newCase.data.id;
  assert.equal((await request(url,assistant,`/api/cases/${c2}`)).status,404);
  assert.equal((await request(url,secretary,`/api/cases/${c2}/deadlines`)).status,404);
  assert.equal((await request(url,assistant,`/api/cases/${c2}/documents`)).status,404);
  assert.equal((await request(url,lawyer,`/api/cases/${c2}`)).status,200);
 }finally{server.kill('SIGTERM');}
});
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
