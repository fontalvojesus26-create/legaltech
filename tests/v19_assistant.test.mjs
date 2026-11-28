import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash}from 'node:crypto';
import {createRemoteClient}from '../src/remote-client.mjs';
import {prepareAssistantQuestion,assistantIntro,assistantCopyText,evidenceReviewLabel}from '../src/case-assistant.mjs';
import {canOpenWorkspaceView}from '../src/workspace-access.mjs';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey='sb_publishable_test',uid='11111111-1111-4111-8111-111111111111',caseId='44444444-4444-4444-8444-444444444444',firm='22222222-2222-4222-8222-222222222222',sourceId='55555555-5555-4555-8555-555555555555',fileId='66666666-6666-4666-8666-666666666666';
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal,sub:uid})).toString('base64url')+'.sig';
const good=Buffer.from('Texto ficticio para comprobación de integridad.');
const sha=createHash('sha256').update(good).digest('hex');
const file={id:fileId,firm_id:firm,case_id:caseId,title:'Archivo QA',classification:'trabajo',object_path:`${firm}/${caseId}/${fileId}/qa.txt`,sha256:sha,size_bytes:good.length,mime_type:'text/plain'};
const row={kind:'texto',source_id:sourceId,title:'Documento ficticio',locator:'Versión 2 · páginas 1–2 de 4',excerpt:'Fragmento ficticio con ⟦caducidad⟧',review_state:'pendiente',state:'ocr_local',body:'Texto ficticio completo',metadata:{case_id:caseId,file_id:fileId,sha256:sha}};
const packet={case_id:caseId,mode:'documentos',query:'caducidad',rows:[row],total_matches:1,counts:{texto:1,documento:1},documents_without_text:0,page:0,generated_at:'2026-10-31T01:00:00Z'};
const response=(data,status=200)=>({ok:status<400,status,json:async()=>data});
function mock(){const calls=[];return{calls,packet,source:row,file,bytes:good,async fetch(uri,options={}){calls.push({uri,options});
 if(uri.includes('/token?'))return response({access_token:jwt('aal1'),expires_in:3600,user:{id:uid}});
 if(uri.includes('/auth/v1/user'))return response({id:uid,factors:[{id:'f',factor_type:'totp',status:'verified'}]});
 if(uri.includes('/factors/f/challenge'))return response({id:'c'});
 if(uri.includes('/factors/f/verify'))return response({access_token:jwt('aal2'),expires_in:3600});
 if(uri.includes('/lt6_staff?'))return response([{user_id:uid,firm_id:firm,display_name:'Abogado QA',role:'abogado',active:true}]);
 if(uri.includes('/rpc/lt19_query_evidence'))return response(this.packet);
 if(uri.includes('/rpc/lt19_evidence_source'))return response(this.source);
 if(uri.includes('/lt6_documents?'))return response([this.file]);
 if(uri.includes('/storage/v1/'))return{ok:true,status:200,arrayBuffer:async()=>this.bytes.buffer.slice(this.bytes.byteOffset,this.bytes.byteOffset+this.bytes.byteLength)};
 throw Error('Consulta inesperada '+uri);
 }};}
async function login(m){const c=createRemoteClient({url,publishableKey},m.fetch.bind(m));await c.signIn('ficticio@example.invalid','contraseña');await c.verifyMfa('123456');return c;}
test('asistente: interpreta consultas guiadas y conserva las palabras relevantes',()=>{
 assert.deepEqual(prepareAssistantQuestion('¿Qué dice la sentencia sobre caducidad?'),{mode:'documentos',query:'caducidad',question:'¿Qué dice la sentencia sobre caducidad?'});
 assert.equal(prepareAssistantQuestion('¿Qué está pendiente?').mode,'pendientes');
 assert.equal(prepareAssistantQuestion('¿Cuál fue la última actuación?').query,'');
 assert.equal(prepareAssistantQuestion('¿Qué decisión se registró?').query,'');
 assert.equal(prepareAssistantQuestion('caducidad','buscar').mode,'buscar');
 assert.throws(()=>prepareAssistantQuestion('x'.repeat(301)),/inválida/);
});
test('asistente: insuficiencia de evidencia no se transforma en negación de hechos',()=>{
 assert.match(assistantIntro({rows:[]}),/no demuestra que el hecho o documento no exista/);
 assert.match(evidenceReviewLabel(row),/OCR pendiente de cotejo/);
 assert.match(evidenceReviewLabel({...row,metadata:{match_status:'pendiente_cotejo'}}),/Identidad pendiente de cotejo/);
 assert.match(evidenceReviewLabel({...row,review_state:'desactualizado'}),/desactualizada/);
});
test('asistente: copia la fuente, versión, alcance y huella sin inventar una decisión',()=>{
 const text=assistantCopyText({caseTitle:'Expediente QA',question:'caducidad',packet});
 for(const expected of ['[F1]','páginas 1–2 de 4',sourceId,sha,'no constituyen una conclusión','esta copia contiene 1'])assert.ok(text.includes(expected));
 assert.doesNotMatch(text,/demanda ganada|sentencia aprobada/i);
});
test('asistente: Marketing no puede abrir la sección',()=>{
 assert.equal(canOpenWorkspaceView({role:'marketing',active:true},{marketing:true},'assistant'),false);
 assert.equal(canOpenWorkspaceView({role:'abogado',active:true},{is_admin:true},'assistant'),true);
});
test('asistente: sin MFA no consulta fuentes, búsquedas ni archivos',async()=>{
 const m=mock(),c=createRemoteClient({url,publishableKey},m.fetch.bind(m));
 await assert.rejects(c.queryCaseEvidence({caseId}),/MFA/);await assert.rejects(c.getCaseEvidenceSource({caseId,kind:'texto',sourceId}),/MFA/);await assert.rejects(c.downloadEvidenceDocument({caseId,kind:'texto',sourceId}),/MFA/);assert.equal(m.calls.length,0);
});
test('asistente: parámetros inválidos y respuestas de otro expediente se rechazan',async()=>{
 const m=mock(),c=await login(m),before=m.calls.length;
 for(const data of [{mode:'marketing'},{page:-1},{query:'x'.repeat(301)}])await assert.rejects(c.queryCaseEvidence({caseId,...data}),/inválida/);
 assert.equal(m.calls.length,before);m.packet={...packet,case_id:uid};await assert.rejects(c.queryCaseEvidence({caseId}),/no corresponde/);
});
test('asistente: consulta parametrizada y referencia específica sin identidad elegida por el navegador',async()=>{
 const m=mock(),c=await login(m);await c.queryCaseEvidence({caseId,mode:'documentos',query:'caducidad',page:2});
 assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_case:caseId,p_mode:'documentos',p_query:'caducidad',p_page:2});
 await c.getCaseEvidenceSource({caseId,kind:'texto',sourceId});assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_case:caseId,p_kind:'texto',p_source:sourceId});
 m.source=null;await assert.rejects(c.getCaseEvidenceSource({caseId,kind:'texto',sourceId}),/no disponible o desactualizada/);
});
test('asistente: descarga vuelve a autorizar la fuente y valida el original',async()=>{
 const m=mock(),c=await login(m);assert.equal((await c.downloadEvidenceDocument({caseId,kind:'texto',sourceId})).verified,true);
 m.bytes=Buffer.from('X'.repeat(good.length));await assert.rejects(c.downloadEvidenceDocument({caseId,kind:'texto',sourceId}),/SHA-256/);
 const count=m.calls.filter(c=>c.uri.includes('/storage/')).length;m.file={...file,case_id:uid};await assert.rejects(c.downloadEvidenceDocument({caseId,kind:'texto',sourceId}),/no corresponde/);
 assert.equal(m.calls.filter(c=>c.uri.includes('/storage/')).length,count);
});
