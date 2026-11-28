import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
const here=fileURLToPath(new URL('../',import.meta.url));
const temp=mkdtempSync(path.join(os.tmpdir(),'lt777-library-'));
let server;
function child(script, extras={}){
 const result=spawnSync(process.execPath,[path.join(here,'src',script)],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp,...extras}});
 assert.equal(result.status,0,result.stderr+' '+result.stdout);return result.stdout;
}
async function setup(){
 child('migrate.mjs');const output=child('seed.mjs',{DEMO_SEED:'1'});const accounts={};
 for(const line of output.split('\n')){const m=line.match(/^(abogado|auxiliar|secretaria): (\S+) \/ (\S+)$/);if(m)accounts[m[1]]={email:m[2],password:m[3]};}
 server=spawn(process.execPath,[path.join(here,'src/server.mjs')],{cwd:here,env:{...process.env,LEGALTECH_DATA_DIR:temp,PORT:'0'},stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Servidor no inició')),8000);let output='';server.stdout.on('data',d=>{output+=d.toString();const m=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});server.on('exit',c=>reject(Error('Servidor terminó '+c)));});
 return {url,accounts};
}
async function login(url,credentials){const r=await fetch(url+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0],data=await r.json();return {cookie,csrf:data.csrf};}
async function req(url,sess,path,method='GET',body){const headers={'Cookie':sess.cookie};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=sess.csrf;}const r=await fetch(url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const response=await r.json();return {status:r.status,body:response};}
const source={kind:'auto',authority:'corte_constitucional',title:'Ficha de laboratorio, sin contenido jurídico real',identifier:'A386-16',decision_date:'2016-08-03',docket:'PRUEBA-TEMPORAL',topics:'reserva, revisión humana, derechos',summary:'Material ficticio en entorno de prueba que no se debe citar como doctrina judicial.',official_url:'https://www.corteconstitucional.gov.co/relatoria/autos/2016/a386-16.htm'};
test('v0.3: biblioteca jurídica local con FTS, revisión, invalidación y acceso por rol',async()=>{
 const {url,accounts}=await setup();
 try{
  const lawyer=await login(url,accounts.abogado),assistant=await login(url,accounts.auxiliar),secretary=await login(url,accounts.secretaria);
  assert.equal((await req(url,lawyer,'/api/legal/portals')).status,200);
  assert.equal((await req(url,secretary,'/api/legal/sources')).body.items.length,0);
  assert.equal((await req(url,assistant,'/api/legal/sources','POST',source)).status,403);
  assert.equal((await req(url,lawyer,'/api/legal/sources','POST',{...source,official_url:'https://consejodeestado.gov.co.evil.test/relatoria'})).status,400);
  assert.equal((await req(url,lawyer,'/api/legal/sources','POST',{...source,official_url:'http://www.corteconstitucional.gov.co/relatoria/autos/2016/a386-16.htm'})).status,400);
  assert.equal((await req(url,lawyer,'/api/legal/sources','POST',{...source,official_url:'https://consejodeestado.gov.co/buscador-de-jurisprudencia2/index.htm'})).status,400);
  const created=await req(url,lawyer,'/api/legal/sources','POST',source);assert.equal(created.status,201,JSON.stringify(created.body));
  const id=created.body.id,base=`/api/legal/sources/${id}`;
  assert.equal((await req(url,secretary,base)).status,404);
  assert.equal((await req(url,assistant,base)).status,200);
  assert.equal((await req(url,lawyer,base+'/review','POST',{decision:'revisada',review_note:'Consulté una fuente de prueba, y vi que la ficha estaba incompleta.'})).status,409);
  const passage=await req(url,lawyer,base+'/passages','POST',{locator:'Fundamento X (ficticio)',exact_text:'Texto de laboratorio; no representa la doctrina de ninguna autoridad.',analysis_note:'Este texto está destinado exclusivamente a probar el buscador.'});assert.equal(passage.status,201);
  const pid=passage.body.id;
  const query=await req(url,assistant,'/api/legal/sources?q=labORAtorio');assert.equal(query.status,200,JSON.stringify(query.body));assert.equal(query.body.items.length,1);
  const phrase=await req(url,assistant,'/api/legal/sources?q=doctrina%20autoridad');assert.equal(phrase.body.items.length,1);
  assert.equal((await req(url,assistant,'/api/legal/sources?q=%22%20OR%20%22')).status,200);
  assert.equal((await req(url,lawyer,base+`/passages/${pid}/citation`)).status,409);
  assert.equal((await req(url,secretary,'/api/legal/sources')).body.items.length,0);
  assert.equal((await req(url,assistant,base+'/review','POST',{decision:'revisada',review_note:'La consulta fue realizada manualmente contra un documento fuente.'})).status,403);
  const review=await req(url,lawyer,base+'/review','POST',{decision:'revisada',review_note:'Cotejo ficticio en entorno de prueba; fragmento ubicado y comparado con referencia de laboratorio.'});assert.equal(review.status,200);
  assert.equal(review.body.externalVerificationPerformed,false);
  assert.equal((await req(url,secretary,'/api/legal/sources?q=laboratorio')).body.items.length,1);
  const citation=await req(url,lawyer,base+`/passages/${pid}/citation`);assert.equal(citation.status,200);assert.match(citation.body.citation,/Corte Constitucional/);assert.match(citation.body.citation,/a386-16\.htm/);
  const cases=(await req(url,lawyer,'/api/cases')).body.items;const cid=cases[0].id;
  assert.equal((await req(url,secretary,`/api/cases/${cid}/legal-references`)).status,403);
  assert.equal((await req(url,assistant,`/api/cases/${cid}/legal-references`,'POST',{passage_id:pid,relevance_note:'Referencia para fines de prueba técnica'})).status,403);
  const linked=await req(url,lawyer,`/api/cases/${cid}/legal-references`,'POST',{passage_id:pid,relevance_note:'Pertinencia de laboratorio: revisar alcance antes de cualquier documento.'});assert.equal(linked.status,201,JSON.stringify(linked.body));
  assert.equal((await req(url,assistant,`/api/cases/${cid}/legal-references`)).body.items.length,1);
  assert.equal((await req(url,lawyer,base,'PATCH',{topics:'Cambio simulado que exige repetir revisión'})).status,200);
  assert.equal((await req(url,secretary,base)).status,404);
  assert.equal((await req(url,lawyer,base+`/passages/${pid}/citation`)).status,409);
  assert.equal((await req(url,lawyer,base+`/passages/${pid}`,'DELETE')).status,409);
  assert.equal((await req(url,lawyer,`/api/cases/${cid}/legal-references`)).body.items[0].status,'pendiente');
  assert.equal((await req(url,lawyer,base+'/review','POST',{decision:'observada',review_note:'Debe corroborarse el cambio con el texto fuente y confirmar la vigencia.'})).status,200);
  assert.equal((await req(url,secretary,'/api/legal/sources')).body.items.length,0);
 }finally{server.kill('SIGTERM');}
});
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
