import test from 'node:test';
import assert from 'node:assert/strict';
import{createRemoteClient}from'../src/remote-client.mjs';
import{draftTemplate,nextReferenceLabel,missingDraftCitations,compareDraftText,draftExportText,draftExportDocx,draftReferenceRequests}from'../src/writing-workshop.mjs';
import{canOpenWorkspaceView}from'../src/workspace-access.mjs';
const uid='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',caseId='44444444-4444-4444-8444-444444444444',id='55555555-5555-4555-8555-555555555555';
const source={label:'F1',kind:'expediente',source_id:caseId,title:'Expediente QA',locator:'Registro del expediente',quote:'Texto ficticio que sirve de soporte.',metadata:{case_id:caseId}};
const version={id,draft_id:id,case_id:caseId,revision:3,title:'Escrito de prueba',body:'Texto ficticio [F1] sin hechos ni datos reales.',source_refs:[source],classification:'trabajo',template_key:'memorial',stage:'borrador',content_sha256:'a'.repeat(64)};
const payload={version,approved_export:false,case_title:'Expediente ficticio',source_checks:[{label:'F1',ok:true}],exported_at:'2026-10-31T01:00:00Z'};
const sample={caseId,classification:'trabajo',templateKey:'memorial',title:version.title,body:version.body,sourceRefs:draftReferenceRequests([source]),note:'Registro ficticio de prueba'};
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal,sub:uid})).toString('base64url')+'.sig';
const response=(data,status=200)=>({ok:status<400,status,json:async()=>data});
function mock(){const calls=[];return{calls,version,payload,async fetch(uri,options={}){calls.push({uri,options});
 if(uri.includes('/token?'))return response({access_token:jwt('aal1'),expires_in:3600,user:{id:uid}});
 if(uri.includes('/auth/v1/user'))return response({id:uid,factors:[{id:'f',factor_type:'totp',status:'verified'}]});
 if(uri.includes('/factors/f/challenge'))return response({id:'c'});
 if(uri.includes('/factors/f/verify'))return response({access_token:jwt('aal2'),expires_in:3600});
 if(uri.includes('/lt6_staff?'))return response([{user_id:uid,firm_id:firm,display_name:'Abogado QA',role:'abogado',active:true}]);
 if(uri.includes('/rpc/lt20_get_draft'))return response({version:this.version,source_checks:[],can_write:true,can_review:true});
 if(uri.includes('/rpc/lt20_list_drafts'))return response([]);
 if(uri.includes('/rpc/lt20_export_draft'))return response(this.payload);
 if(uri.includes('/lt20_draft_versions'))return response([this.version]);
 throw Error('Consulta inesperada '+uri);
 }};}
async function login(m){const c=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},m.fetch.bind(m));await c.signIn('ficticio@example.invalid','contraseña');await c.verifyMfa('123456');return c;}
function zipTexts(bytes){const result={},v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let offset=0;while(v.getUint32(offset,true)===0x04034b50){const size=v.getUint32(offset+18,true),names=v.getUint16(offset+26,true),extra=v.getUint16(offset+28,true),name=new TextDecoder().decode(bytes.slice(offset+30,offset+30+names)),start=offset+30+names+extra;result[name]=new TextDecoder().decode(bytes.slice(start,start+size));offset=start+size;}return result;}
test('taller: plantillas dejan datos por completar sin inventar normas ni hechos',()=>{
 for(const key of ['memorial','solicitud_documentos','informe_interno','libre']){const t=draftTemplate(key,{caseTitle:'Caso ficticio',day:'2026-10-30'});assert.ok(t.body.includes('[COMPLETAR'));assert.ok(t.body.includes('Caso ficticio'));assert.doesNotMatch(t.body,/Ley \d|artículo \d|sentencia favorable/);}
});
test('taller: conserva identificadores y detecta referencias retiradas',()=>{
 assert.equal(nextReferenceLabel([{label:'F1'},{label:'F5'}]),'F6');
 assert.deepEqual(missingDraftCitations('Cita [F1] y [F3].',[source]),['F3']);
 assert.deepEqual(draftReferenceRequests([source]),[{label:'F1',kind:'expediente',source_id:caseId,quote:source.quote}]);
});
test('taller: comparación conserva extremos y muestra el bloque cambiado',()=>{
 const diff=compareDraftText('Inicio\nDato anterior\nFin','Inicio\nDato revisado\nFin');assert.deepEqual(diff.removed,['Dato anterior']);assert.deepEqual(diff.added,['Dato revisado']);assert.equal(diff.unchangedPrefix,1);assert.equal(diff.unchangedSuffix,1);
});
test('taller: exportación de borrador conserva aviso, fuentes y trazabilidad',()=>{
 const text=draftExportText(payload);for(const s of ['BORRADOR','[F1]',source.quote,version.content_sha256,'no constituye una versión aprobada'])assert.ok(text.toLowerCase().includes(s.toLowerCase()));
 const parts=zipTexts(draftExportDocx(payload));assert.match(parts['word/footer1.xml'],/BORRADOR/);assert.match(parts['word/document.xml'],/Fuentes vinculadas/);assert.match(parts['word/document.xml'],/w:w="12240" w:h="15840"/);
});
test('taller: Word escapa texto y no incorpora macros ni vínculos externos',()=>{
 const parts=zipTexts(draftExportDocx({...payload,version:{...version,body:'Dato <script>alert(1)</script> y & fuente [F1].'}}));
 assert.match(parts['word/document.xml'],/&lt;script&gt;/);assert.doesNotMatch(parts['word/document.xml'],/<script>/);assert.ok(Object.keys(parts).every(n=>!n.includes('vba')));assert.doesNotMatch(parts['word/_rels/document.xml.rels'],/TargetMode="External"/);
 assert.throws(()=>draftExportDocx({...payload,version:{...version,body:'Caracter de control '+String.fromCharCode(1)}}),/incompatibles/);
});
test('taller: solo produce exportación revisada con aprobación y fuentes vigentes',()=>{
 assert.throws(()=>draftExportDocx({...payload,approved_export:true}),/aprobación/);
 const approved={...payload,approved_export:true,version:{...version,stage:'aprobado',review_confirmed:true,reviewed_by:uid,reviewed_at:'2026-10-31T01:00:00Z',review_note:'Constancia de cotejo ficticia'}};
 assert.doesNotMatch(zipTexts(draftExportDocx(approved))['word/footer1.xml'],/BORRADOR/);
 assert.throws(()=>draftExportText({...approved,source_checks:[{ok:false}]}),/aprobación/);
});
test('taller: Marketing no tiene navegación ni acceso al taller',()=>{assert.equal(canOpenWorkspaceView({role:'marketing',active:true},{marketing:true},'writing'),false);});
test('taller: MFA obligatorio antes de listar, guardar, abrir historial o exportar',async()=>{
 const m=mock(),c=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},m.fetch.bind(m));
 for(const fn of[()=>c.listDrafts({caseId}),()=>c.getDraft(id),()=>c.listDraftHistory(id),()=>c.saveDraft(sample),()=>c.exportDraft({versionId:id})])await assert.rejects(fn(),/MFA/);assert.equal(m.calls.length,0);
});
test('taller: guarda datos y referencia anterior sin elegir autor, fecha o huella',async()=>{
 const m=mock(),c=await login(m);await c.saveDraft({...sample,draftId:id,previousId:uid,createdBy:uid,reviewedBy:uid,contentSha256:'f'.repeat(64)});const data=JSON.parse(m.calls.at(-1).options.body);
 assert.equal(data.previous_id,uid);assert.deepEqual(data.source_refs,sample.sourceRefs);for(const key of['created_by','created_at','firm_id','content_sha256','reviewed_by','revision'])assert.equal(key in data,false);
});
test('taller: impide parámetros inválidos y aprobación sin confirmación antes de consultar',async()=>{
 const m=mock(),c=await login(m),before=m.calls.length;
 for(const patch of[{body:'x'},{sourceRefs:[{...source,label:'F0'}]},{stage:'aprobado',reviewNote:'Constancia ficticia suficiente',reviewConfirmed:false}])await assert.rejects(c.saveDraft({...sample,...patch}),/Complete|cotejo/);
 await assert.rejects(c.exportDraft({versionId:id,approved:'true'}),/inválida/);assert.equal(m.calls.length,before);
 await c.exportDraft({versionId:id,approved:false});assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_version:id,p_approved:false});
});

test('taller: los saltos de página de PDF se representan como párrafos en Word sin alterar el texto',()=>{const withLine={...payload,version:{...version,source_refs:[{...source,quote:'Antes del salto\nDespués del salto'}]}};const withPage={...payload,version:{...version,source_refs:[{...source,quote:'Antes del salto\fDespués del salto'}]}};assert.deepEqual(draftExportDocx(withPage),draftExportDocx(withLine));});
