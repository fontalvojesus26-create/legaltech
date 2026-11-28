import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRemoteClient}from '../src/remote-client.mjs';
import {createArchiveHandler,checkedPdf,validateArchiveInput}from '../supabase/functions/lt26-incorporate-pdf/handler.mjs';
const id=n=>'97000000-0000-4000-8000-'+String(n).padStart(12,'0');
const pdf=new TextEncoder().encode('%PDF-1.7\nFICTICIO PARA ENSAYO');
const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pdf)),n=>n.toString(16).padStart(2,'0')).join('');
const input={request_id:id(1),file_id:id(2),sha256:hash,size_bytes:pdf.length,title:'Sentencia ficticia',document_kind:'sentencia',page_count:2,locator:'Página 1',note:'Constancia ficticia de incorporación',confirm_original:true};
const siteOrigin='https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site',url='https://wwiyzwsgtwctuyxgjyjj.supabase.co';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const request=(body=input,headers={})=>new Request(url+'/functions/v1/lt26-incorporate-pdf',{method:'POST',headers:{Authorization:'Bearer unit-test-user','Content-Type':'application/json',Origin:siteOrigin,...headers},body:JSON.stringify(body)});
function runner({duplicate=false,busy=false,denied=false,badPath=false,corruptSource=false,corruptCopy=false,lostUpload=false,uploadConflict=false,finishDenied=false}={}){
 const calls=[],result={job_id:id(1),file_id:id(2),case_id:id(3),watch_id:id(4),sha256:hash,state:'complete',document_id:id(5),linked_existing:duplicate};
 let finished=false,released=false;
 const fetchFn=async(u,o={})=>{
  calls.push({u,o});assert.equal(o.redirect,'error');
  if(u.endsWith('/auth/v1/user'))return json({id:id(8)});
  if(u.endsWith('/rpc/lt26_archive')){assert.equal(o.headers.Authorization,'Bearer unit-test-user');assert.equal(JSON.parse(o.body).p_action,'prepare');return denied?json({},403):json({...result,state:'prepared',document_id:null});}
  if(u.endsWith('/rpc/lt26_archive_worker')){
   assert.equal(o.headers.Authorization,'Bearer server-test-key');const {p_action:a,p_data:d}=JSON.parse(o.body);assert.equal(d.actor_id,id(8));assert.equal(d.job_id,id(1));
   if(a==='claim')return json(busy?{busy:true}:duplicate?result:{...result,state:'processing',document_id:null,lease_id:id(6),firm_id:id(7),size_bytes:pdf.length,target_id:id(5),object_path:badPath?'outside.pdf':id(7)+'/'+id(3)+'/'+id(5)+'/original.pdf',source_path:id(7)+'/'+id(4)+'/'+id(2)+'/attachment.pdf'});
   assert.equal(d.lease_id,id(6));
   if(a==='release'){released=true;return json({released:true});}
   if(a==='finish'){if(finishDenied)return json({},403);assert.equal(d.verified_size,pdf.length);assert.equal(d.verified_sha256,hash);finished=true;return json(result);}
  }
  if(u.includes('/authenticated/777-legaltech-sync/')){assert.equal(o.headers.Authorization,'Bearer unit-test-user');return new Response(corruptSource?new Uint8Array(pdf.length):pdf);}
  if(u.includes('/object/777-legaltech-sentencias/')){assert.equal(o.headers['x-upsert'],'false');assert.equal(o.headers.Authorization,'Bearer server-test-key');assert.equal(o.headers['Content-Type'],'application/pdf');assert.deepEqual(o.body,pdf);if(lostUpload)throw Error('PRIVATE ERROR');return json({},uploadConflict?409:200);}
  if(u.includes('/authenticated/777-legaltech-sentencias/')){assert.equal(o.headers.Authorization,'Bearer server-test-key');return new Response(corruptCopy?new Uint8Array(pdf.length):pdf);}
  throw Error('Unexpected request');
 };
 return{fn:createArchiveHandler({url,anonKey:'public-test-key',serviceKey:'server-test-key',siteOrigin,fetchFn}),calls,get finished(){return finished;},get released(){return released;}};
}
test('archivo: valida clasificación, huella, páginas, localizador y confirmación explícita',()=>{
 assert.equal(validateArchiveInput(input),true);
 for(const change of [{confirm_original:null},{page_count:0},{page_count:1.5},{page_count:10001},{document_kind:'contrato'},{sha256:'invalid'},{size_bytes:6000000},{locator:''},{note:'corta'},{title:null},{request_id:'../escape'}])assert.equal(validateArchiveInput({...input,...change}),false);
});
test('archivo: copia bytes privados, los relee y finaliza con huella y tamaño comprobados',async()=>{
 const m=runner(),r=await m.fn(request()),value=await r.json();assert.equal(r.status,200);assert.equal(value.document_id,id(5));assert.equal(m.finished,true);assert.equal(m.calls.filter(c=>c.u.includes('/storage/')).length,3);assert.ok(!JSON.stringify(value).includes('object_path'));assert.equal(r.headers.get('access-control-allow-origin'),siteOrigin);
});
test('archivo: un PDF ya incorporado reutiliza el registro sin subir ni reclasificar',async()=>{const m=runner({duplicate:true}),r=await m.fn(request());assert.equal(r.status,200);assert.equal((await r.json()).linked_existing,true);assert.equal(m.calls.filter(c=>c.u.includes('/storage/')).length,0);});
test('archivo: ejecución simultánea devuelve reintento sin copiar',async()=>{const m=runner({busy:true});assert.equal((await m.fn(request())).status,409);assert.equal(m.calls.filter(c=>c.u.includes('/storage/')).length,0);});
test('archivo: permiso denegado impide tocar Storage',async()=>{const m=runner({denied:true});assert.equal((await m.fn(request())).status,403);assert.equal(m.calls.filter(c=>c.u.includes('/storage/')).length,0);});
test('archivo: ruta de destino discordante no permite una copia fuera del expediente',async()=>{const m=runner({badPath:true});assert.equal((await m.fn(request())).status,503);assert.equal(m.calls.filter(c=>c.u.includes('/storage/')).length,0);assert.equal(m.finished,false);});
test('archivo: fuente corrupta cancela antes de subir y libera el arrendamiento',async()=>{const m=runner({corruptSource:true});assert.equal((await m.fn(request())).status,503);assert.equal(m.calls.filter(c=>c.o.method==='POST'&&c.u.includes('/storage/')).length,0);assert.equal(m.released,true);});
test('archivo: copia persistida corrupta nunca queda disponible en la base',async()=>{const m=runner({corruptCopy:true});assert.equal((await m.fn(request())).status,503);assert.equal(m.finished,false);assert.equal(m.released,true);});
test('archivo: reintenta una subida de respuesta perdida o duplicada sin sobrescribir',async()=>{for(const opt of [{lostUpload:true},{uploadConflict:true}]){const m=runner(opt);assert.equal((await m.fn(request())).status,200);assert.equal(m.finished,true);}});
test('archivo: permiso revocado durante la copia impide finalizar y oculta errores internos',async()=>{const m=runner({finishDenied:true}),r=await m.fn(request()),v=await r.text();assert.equal(r.status,403);assert.equal(m.finished,false);assert.ok(!v.includes('PRIVATE'));assert.equal(m.released,true);});
test('archivo: rechaza origen ajeno, solicitud inválida y falta de acceso antes de autenticar',async()=>{const m=runner();assert.equal((await m.fn(request(input,{Origin:'https://untrusted.example'}))).status,403);assert.equal((await m.fn(request({...input,confirm_original:false}))).status,400);assert.equal((await m.fn(request(input,{Authorization:''}))).status,401);assert.equal(m.calls.length,0);});
test('archivo: PDF con tamaño, firma, huella o longitud desbordada se rechaza',async()=>{
 await assert.rejects(checkedPdf(new Response(pdf,{headers:{'Content-Length':'999'}}),pdf.length,hash));
 await assert.rejects(checkedPdf(new Response(pdf),pdf.length-1,hash));
 await assert.rejects(checkedPdf(new Response(pdf),pdf.length+1,hash));
 await assert.rejects(checkedPdf(new Response(pdf),pdf.length,'0'.repeat(64)));
 await assert.rejects(checkedPdf(new Response(new Uint8Array(pdf.length)),pdf.length,hash));
});
test('archivo: interfaz abre el expediente y conserva la separación del cotejo jurídico',()=>{
 const sync=fs.readFileSync(new URL('../public/sync-ui.js',import.meta.url),'utf8'),app=fs.readFileSync(new URL('../public/supabase-app.js',import.meta.url),'utf8');assert.match(sync,/incorporateJudicialFile/);assert.match(sync,/crypto.randomUUID/);assert.match(sync,/pendiente de revisión jurídica/);assert.match(app,/onOpenArchive:caseId=>\{openView\('import',true\);imported.openCase/);assert.match(app,/!skipLoad&&view==='import'/);
});
test('archivo remoto: sin MFA no consulta enlaces ni incorpora documentos y rechaza datos incompletos',async()=>{
 const calls=[],client=createRemoteClient({url,publishableKey:'sb_publishable_test'},async(...args)=>{calls.push(args);throw Error('Unexpected call');});
 await assert.rejects(client.judicialArchiveLinks(id(4),[id(2)]),/MFA/);
 await assert.rejects(client.incorporateJudicialFile(input),/MFA/);
 await assert.rejects(client.getImportedCase(id(3)),/MFA/);
 await assert.rejects(client.incorporateJudicialFile({...input,page_count:0}),/Completa/);
 await assert.rejects(client.judicialArchiveLinks(id(4),Array(21).fill(id(2))),/20 PDF/);
 assert.equal(calls.length,0);
});
