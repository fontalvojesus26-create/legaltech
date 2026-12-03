import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

import {createRemoteClient} from '../src/remote-client.mjs';
import {pendingPdfBatches} from '../public/document-ocr.js';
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

test('lectura completa: reanuda huecos y conserva lotes previos sin superar diez páginas',()=>{
 const ranges=[
  {first_page:1,last_page:4,total_pages:29},
  {first_page:3,last_page:5,total_pages:29},
  {first_page:10,last_page:12,total_pages:29},
  {first_page:13,last_page:20,total_pages:28}
 ];
 assert.deepEqual(pendingPdfBatches(29,ranges),{
  existingPages:8,batches:[{firstPage:6,lastPage:9},{firstPage:13,lastPage:22},{firstPage:23,lastPage:29}]
 });
 ranges.push({first_page:6,last_page:9,total_pages:29});
 assert.deepEqual(pendingPdfBatches(29,ranges).batches,[{firstPage:13,lastPage:22},{firstPage:23,lastPage:29}]);
});

test('cobertura documental: consulta solo rangos de la versión y huella con MFA',async()=>{
 const mock=mockRemote(),calls=[];
 const fetch=async(uri,opt)=>{
  if(!uri.includes('/lt16_text_runs?'))return mock.fetch(uri,opt);
  const params=new URL(uri).searchParams;calls.push(params);
  const row={first_page:1,last_page:2,total_pages:15};
  return r(params.get('offset')==='0'?Array(100).fill(row):[row]);
 };
 const c=createRemoteClient({url,publishableKey},fetch);
 await assert.rejects(c.listDocumentTextRanges(docId,metadata.sha256),/MFA/);
 await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
 const rows=await c.listDocumentTextRanges(docId,metadata.sha256);
 assert.equal(rows.length,101);
 assert.deepEqual(calls.map(p=>p.get('offset')),['0','100']);
 for(const p of calls){
  assert.equal(p.get('select'),'first_page,last_page,total_pages');
  assert.equal(p.get('version_id'),'eq.'+docId);
  assert.equal(p.get('sha256'),'eq.'+metadata.sha256);
 }
});




test('documentos: no recibe faltante sin versión ni acepta OCR de más de diez páginas',async()=>{
 const m=mockRemote(),c=createRemoteClient({url,publishableKey},m.fetch);
 await assert.rejects(c.saveDocumentRequest({caseId,classification:'trabajo',title:'Documento de prueba',state:'recibido',note:'Recepción ficticia'}),/recepción requiere/);
 await assert.rejects(c.saveDocumentText({versionId:docId,sha256:'a'.repeat(64),method:'ocr_local',firstPage:1,lastPage:11,totalPages:18,text:'Texto ficticio'}),/intervalo/);
 await assert.rejects(c.listDocumentVersions(caseId),/MFA/);assert.equal(m.calls.length,0);
});
test('versiones: manda archivo y referencia anterior; el servidor fija autor y huella',async()=>{
 const m=mockRemote();let body;
 const fetch=async(uri,opt)=>{if(uri.includes('/lt16_document_versions')){body=JSON.parse(opt.body);return r([{id:docId,...body}]);}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
 await c.registerDocumentVersion({groupId:u,previousId:docId,caseId,classification:'trabajo',title:'Versión ficticia',originNote:'Procedencia ficticia',fileId:docId});assert.equal(body.previous_id,docId);assert.equal(body.file_id,docId);assert.equal('sha256'in body,false);assert.equal('created_by'in body,false);
});
test('reintento: no vuelve a insertar metadatos, comprueba el archivo y no sobrescribe objetos',async()=>{
 const bytes=Buffer.from('Documento ficticio para probar recuperación'),d={...metadata,sha256:createHash('sha256').update(bytes).digest('hex'),size_bytes:bytes.length};let uploaded=false,metadataWrites=0,uploads=0;const m=mockRemote();
 const fetch=async(uri,opt={})=>{if(uri.includes('/rest/v1/lt6_documents')){if(opt.method==='POST')metadataWrites++;return r([d]);}if(uri.includes('/storage/v1/object/authenticated/'))return uploaded?{ok:true,status:200,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}:{ok:false,status:404};if(uri.includes('/storage/v1/object/777-legaltech-v06/')){assert.equal(opt.headers['x-upsert'],'false');uploaded=true;uploads++;return r({});}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');const file={size:bytes.length,type:d.mime_type,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
 assert.equal((await c.retryDocumentUpload({document:d,file})).verified,true);await c.retryDocumentUpload({document:d,file});assert.equal(metadataWrites,0);assert.equal(uploads,1);
 await assert.rejects(c.retryDocumentUpload({document:d,file:{...file,arrayBuffer:async()=>Buffer.alloc(bytes.length).buffer}}),/huella/);
});

test('carga: conserva el registro si se pierde la comprobación final y el reintento no duplica el archivo',async()=>{
 const bytes=Buffer.from('%PDF-1.4\nDocumento ficticio de recuperación'),m=mockRemote();let d,writes=0,uploads=0,firstRead=true;
 const fetch=async(uri,opt={})=>{if(uri.includes('/rest/v1/lt6_documents')){if(opt.method==='POST'){writes++;d=JSON.parse(opt.body);return r({});}return r([d]);}if(uri.includes('/storage/v1/object/777-legaltech-v06/')){uploads++;return r({});}if(uri.includes('/storage/v1/object/authenticated/')){if(firstRead){firstRead=false;throw Error('Conexión perdida después de cargar');}return{ok:true,status:200,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};}return m.fetch(uri,opt);};
 const c=createRemoteClient({url,publishableKey},fetch);await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');const file={name:'qa.pdf',type:'application/pdf',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};let recoverable;
 await assert.rejects(c.uploadDocument({firmId:firm,caseId,title:'Archivo ficticio',classification:'trabajo',file}),e=>{recoverable=e.document;return !!recoverable?.id;});
 assert.equal((await c.retryDocumentUpload({document:recoverable,file})).verified,true);assert.equal(writes,1);assert.equal(uploads,1);
});

test('Office: carga XLSX y PPTX privados y usa un identificador estable para la nueva serie',async()=>{
 for(const [extension,mime]of [['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation']]){
  const m=mockRemote();let stored;
  const fetch=async(uri,opt={})=>{
   if(uri.includes('/rest/v1/lt6_documents')&&opt.method==='POST'){stored=JSON.parse(opt.body);return r({});}
   if(uri.includes('/storage/v1/object/777-legaltech-v06/')){assert.equal(opt.headers['x-upsert'],'false');return r({});}
   if(uri.includes('/lt16_document_versions')&&opt.method==='POST')return r([{id:docId,...JSON.parse(opt.body)}]);
   return m.fetch(uri,opt);
  };
  const c=createRemoteClient({url,publishableKey},fetch);
  await c.signIn('demo@ejemplo.test','clave');await c.verifyMfa('123456');
  const file={name:'ensayo.'+extension,type:mime,size:good.length,arrayBuffer:async()=>good.buffer.slice(good.byteOffset,good.byteOffset+good.byteLength)};
  const upload=await c.uploadDocument({firmId:firm,caseId,title:'Archivo ficticio',classification:'trabajo',file});
  assert.equal(stored.mime_type,mime);assert.equal(upload.verified,true);
  const version=await c.registerDocumentVersion({newGroupId:u,caseId,classification:'trabajo',title:'Archivo ficticio',originNote:'Carga sintética de ensayo',fileId:upload.id});
  assert.equal(version.group_id,u);assert.equal(version.previous_id,undefined);
 }
});

test('reintento: distingue objeto ausente envuelto en HTTP 400 de otros errores',async()=>{
 const cases=[
  {status:400,body:{statusCode:'404',error:'not_found',code:'NoSuchKey'},missing:true},
  {status:400,body:{statusCode:'404',error:'not_found',code:'NoSuchBucket'},missing:false},
  {status:400,body:{statusCode:'403',error:'unauthorized',code:'AccessDenied'},missing:false},
  {status:403,body:{statusCode:'404',error:'not_found',code:'NoSuchKey'},missing:false},
 ];
 for(const {status,body,missing} of cases){
  const m=mockRemote();
  let writes=0;
  const file={size:good.length,type:metadata.mime_type,arrayBuffer:async()=>good.buffer.slice(good.byteOffset,good.byteOffset+good.byteLength)};
  const c=await login({fetch:async(uri,opt)=>{
   if(uri.includes('/storage/v1/object/authenticated/')&&!writes)return r(body,status);
   if(uri.includes('/storage/v1/object/777-legaltech-v06/')){
    assert.equal(opt.headers['x-upsert'],'false');writes++;return r({},201);
   }
   return m.fetch(uri,opt);
  }});
  if(missing)assert.equal((await c.retryDocumentUpload({document:metadata,file})).verified,true);
  else await assert.rejects(c.retryDocumentUpload({document:metadata,file}),/Acceso al documento denegado/);
  assert.equal(writes,Number(missing));
 }
});
