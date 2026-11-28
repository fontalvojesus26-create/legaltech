import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';import path from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
import {extractText} from '../src/text-extract.mjs';
const here=fileURLToPath(new URL('../',import.meta.url));
const temp=mkdtempSync(path.join(os.tmpdir(),'lt777-analysis-'));let server;
function child(script,extra={}){const r=spawnSync(process.execPath,[path.join(here,'src',script)],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp,...extra}});assert.equal(r.status,0,r.stderr+' '+r.stdout);return r.stdout;}
async function boot(){
 child('migrate.mjs');const text=child('seed.mjs',{DEMO_SEED:'1'}),accounts={};for(const line of text.split('\n')){const m=line.match(/^(abogado|auxiliar|secretaria): (\S+) \/ (\S+)$/);if(m)accounts[m[1]]={email:m[2],password:m[3]};}
 server=spawn(process.execPath,[path.join(here,'src/server.mjs')],{cwd:here,env:{...process.env,LEGALTECH_DATA_DIR:temp,PORT:'0'},stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Timeout iniciando servidor')),8000);server.stdout.on('data',d=>{output+=d.toString();const found=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(found){clearTimeout(timer);resolve(found[0]);}});server.on('exit',code=>reject(Error('Servidor no arrancó '+code+': '+output)));});
 return {url,accounts};
}
async function login(url,account){const r=await fetch(url+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(account)});assert.equal(r.status,200);const d=await r.json();return {cookie:r.headers.get('set-cookie').split(';')[0],csrf:d.csrf};}
async function api(url,sess,endpoint,method='GET',body){const headers={cookie:sess.cookie};if(method!=='GET'){headers['content-type']='application/json';headers['x-csrf-token']=sess.csrf;}const r=await fetch(url+endpoint,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const ct=r.headers.get('content-type')||'';return {status:r.status,data:ct.includes('application/json')?await r.json():await r.text()};}
function docxFixture(){ // ZIP válido mínimo, entrada sin comprimir en directorio central
 const name=Buffer.from('word/document.xml');const body=Buffer.from('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Texto DOCX ficticio para cotejo de pruebas</w:t></w:r></w:p></w:body></w:document>');
 const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(0,8);local.writeUInt32LE(body.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(name.length,26);
 const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(0,10);central.writeUInt32LE(body.length,20);central.writeUInt32LE(body.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(0,42);
 const eocd=Buffer.alloc(22);eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);eocd.writeUInt32LE(46+name.length,12);eocd.writeUInt32LE(30+name.length+body.length,16);
 return Buffer.concat([local,name,body,central,name,eocd]);
}
test('v0.4: extracción DOCX local y rechazo de documentos sin contenido',()=>{
 const buff=docxFixture(),got=extractText(buff,'application/vnd.openxmlformats-officedocument.wordprocessingml.document','');
 assert.equal(got.method,'docx-local');assert.match(got.text,/Texto DOCX ficticio para cotejo de pruebas/);
 const txt=extractText(Buffer.from('Documento ficticio de la firma'), 'text/plain','');assert.match(txt.text,/Documento ficticio/);
 assert.equal(extractText(Buffer.from('   '),'text/plain','').empty,true);
});
test('v0.4: matríz documental, revisión, contraste, versiones y acceso por expediente',async()=>{
 const {url,accounts}=await boot();
 try{
  const l=await login(url,accounts.abogado),a=await login(url,accounts.auxiliar),s=await login(url,accounts.secretaria);
  const caseId=(await api(url,l,'/api/cases')).data.items[0].id,base=`/api/cases/${caseId}`;
  assert.equal((await api(url,s,base+'/analysis')).status,403);
  const txt=Buffer.from('Informe de laboratorio. El testigo afirmó que la puerta estaba cerrada. Otro documento indica que la puerta estaba abierta.').toString('base64');
  const uploaded=await api(url,a,base+'/documents','POST',{title:'Informe ficticio',classification:'trabajo',filename:'informe.txt',base64:txt});assert.equal(uploaded.status,201,JSON.stringify(uploaded.data));const docId=uploaded.data.id;
  assert.equal((await api(url,s,base+'/documents/'+docId+'/extract','POST',{})).status,403);
  const extracted=await api(url,a,base+'/documents/'+docId+'/extract','POST',{});assert.equal(extracted.status,200,JSON.stringify(extracted.data));assert.equal(extracted.data.externalServices,false);
  assert.equal((await api(url,l,base+'/analysis/documents/'+docId+'/text')).status,200);
  const fact={document_id:docId,issue_key:'estado de la puerta',locator:'Folio 1 (ficticio)',proposition:'El testigo indicó que la puerta estaba cerrada.',stance:'respalda',exact_quote:'El testigo afirmó que la puerta estaba cerrada.'};
  assert.equal((await api(url,a,base+'/analysis/facts','POST',{...fact,exact_quote:'Este texto no existe en el archivo original.'})).status,422);
  const f1=await api(url,a,base+'/analysis/facts','POST',fact);assert.equal(f1.status,201,JSON.stringify(f1.data));
  assert.equal((await api(url,a,base+`/analysis/facts/${f1.data.id}/review`,'POST',{review_note:'Se cotejó con el texto previamente extraído del informe ficticio.'})).status,403);
  assert.equal((await api(url,l,base+'/analysis/drafts','POST',{title:'Descargos prematuros',template:'descargos'})).status,409);
  const f2=await api(url,a,base+'/analysis/facts','POST',{...fact,stance:'contradice',proposition:'Otro documento registra una puerta abierta.',exact_quote:'Otro documento indica que la puerta estaba abierta.'});assert.equal(f2.status,201);
  for(const f of [f1,f2])assert.equal((await api(url,l,base+`/analysis/facts/${f.data.id}/review`,'POST',{review_note:'Cotejo directo del fragmento contra la extracción local del documento ficticio.'})).status,200);
  const matrix=await api(url,a,base+'/analysis');assert.equal(matrix.status,200);assert.equal(matrix.data.facts.length,2);assert.equal(matrix.data.contrasts.length,1);
  const draft=await api(url,l,base+'/analysis/drafts','POST',{title:'Descargos de demostración',template:'descargos'});assert.equal(draft.status,201,JSON.stringify(draft.data));assert.equal(draft.data.aiUsed,false);assert.equal(draft.data.facts_used,2);
  const draftId=draft.data.id,read=await api(url,l,base+'/analysis/drafts/'+draftId);assert.match(read.data.item.content,/FUNDAMENTOS FÁCTICOS/);assert.match(read.data.item.content,/El testigo afirmó/);
  assert.equal((await api(url,s,base+'/analysis/drafts/'+draftId)).status,403);
  assert.equal((await api(url,a,base+'/analysis/drafts/'+draftId)).status,200);
  assert.equal((await api(url,a,base+'/analysis/drafts/'+draftId+'/approve','POST',{approval_note:'Control humano exhaustivo de las normas, fuentes, documentos y términos del expediente.'})).status,403);
  assert.equal((await api(url,l,base+'/analysis/drafts/'+draftId,'PATCH',{content:'Demasiado corto'})).status,400);
  assert.equal((await api(url,l,base+'/analysis/drafts/'+draftId+'/approve','POST',{approval_note:'Se revisaron las citas, soportes, referencias, estructura, competencia y términos conforme a la prueba ficticia.'})).status,200);
  assert.equal((await api(url,l,base+'/analysis/drafts/'+draftId,'PATCH',{content:'Texto no autorizado para edición posterior.'})).status,409);
  const dl=await api(url,l,base+'/analysis/drafts/'+draftId+'/download');assert.equal(dl.status,200);assert.match(dl.data,/BORRADOR SUJETO A REVISIÓN/);
  const newClient=await api(url,l,'/api/clients','POST',{name:'Cliente aislado ficticio'});
  const second=await api(url,l,'/api/cases','POST',{client_id:newClient.data.id,title:'Expediente separado',specialty:'disciplinario'});
  assert.equal((await api(url,a,`/api/cases/${second.data.id}/analysis`)).status,404);
  const users=(await api(url,l,'/api/users')).data.items,aid=users.find(x=>x.role==='auxiliar').id;
  assert.equal((await api(url,l,base+`/members/${aid}`,'DELETE')).status,200);
  assert.equal((await api(url,a,base+'/analysis')).status,404);
  assert.equal((await api(url,a,base+'/analysis/drafts/'+draftId)).status,404);
 }finally{server.kill('SIGTERM');}
});
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
