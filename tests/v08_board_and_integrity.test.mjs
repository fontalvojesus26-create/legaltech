import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildDeadlineBoard,todayBogota} from '../src/deadline-board.mjs';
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
test('semáforo local diferencia fechas vencidas, próximos siete días y actuaciones cumplidas',()=>{
 const b=buildDeadlineBoard([
  {due_on:'2026-10-28',reviewed_at:null,completed_at:null},
  {due_on:'2026-10-29',reviewed_at:'2026-10-28T12:00:00Z',completed_at:null},
  {due_on:'2026-11-04',reviewed_at:null,completed_at:null},
  {due_on:'2026-11-05',reviewed_at:null,completed_at:null},
  {due_on:'2026-10-01',reviewed_at:'2026-10-01',completed_at:'2026-10-02'},
  {due_on:'2026-02-30',reviewed_at:null,completed_at:null}
 ],{today:'2026-10-29',windowDays:7});
 assert.deepEqual(b.counts,{vencido:1,proximo:2,posterior:1,cumplido:1,sin_revision:3});
 assert.equal(b.invalidDates,1);
});
test('fecha Bogotá respeta reloj explícito y no usa hora local del servidor',()=>{
 assert.equal(todayBogota(new Date('2026-10-30T04:45:00Z')),'2026-10-29');
 assert.throws(()=>buildDeadlineBoard([],{today:'2026-02-30'}),/inválida/);
});
test('sin AAL2 no existe lectura de términos globales ni archivos',async()=>{
 const m=mockRemote(),c=createRemoteClient({url,publishableKey},m.fetch);
 await assert.rejects(c.listAllDeadlines(),/MFA/);
 await assert.rejects(c.downloadDocument(metadata),/MFA/);
 assert.equal(m.calls.length,0);
});
test('descarga legal verifica SHA256 y longitud antes de devolver Blob',async()=>{
 const m=mockRemote(),c=await login(m);
 const docs=await c.listDocuments(caseId);
 assert.equal(docs[0].sha256,metadata.sha256);
 const result=await c.downloadDocument(docs[0]);
 assert.equal(result.verified,true);
 assert.equal(result.sha256,metadata.sha256);
 assert.equal(Buffer.from(await result.blob.arrayBuffer()).equals(good),true);
 assert.equal((await c.listAllDeadlines()).length,1);
});
test('alteración de contenido o longitud bloquea la descarga aun con MFA',async()=>{
 const altered=Buffer.from('C'.repeat(good.length));const m=mockRemote(altered),c=await login(m);
 await assert.rejects(c.downloadDocument(metadata),/SHA-256 no coincide/);
 const short=mockRemote(Buffer.from('corto'));const c2=await login(short);
 await assert.rejects(c2.downloadDocument(metadata),/tamaño distinto/);
});
test('un objeto sin vínculo con firma expediente o hash se rechaza antes de llamar Storage',async()=>{
 const m=mockRemote(),c=await login(m);const count=m.calls.length;
 await assert.rejects(c.downloadDocument({...metadata,object_path:`${firm}/${caseId}/${u}/cambiado.txt`}),/Metadatos/);
 await assert.rejects(c.downloadDocument({...metadata,sha256:'0'.repeat(63)}),/Metadatos/);
 await assert.rejects(c.downloadDocument(metadata.object_path),/metadatos/i);
 assert.equal(m.calls.length,count);
});
test('portal v0.8 incluye tablero y chequeo criptográfico; SQL de comprobación no modifica tablas',()=>{
 const html=fs.readFileSync(new URL('../public/supabase.html',import.meta.url),'utf8');
 const app=fs.readFileSync(new URL('../public/supabase-app.js',import.meta.url),'utf8');
 const sql=fs.readFileSync(new URL('../db/preflight/V08_VERIFICACION_SOLO_LECTURA.sql',import.meta.url),'utf8');
 for(const id of ['deadline-dashboard','count-overdue','count-soon','count-unreviewed','global-deadlines'])assert.match(html,new RegExp(`id="${id}"`));
 assert.match(app,/downloadDocument\(d\)/);
 assert.match(sql,/storage\.buckets/);
 assert.doesNotMatch(sql,/\b(INSERT INTO|UPDATE |DELETE FROM|DROP TABLE|CREATE TABLE|ALTER TABLE)\b/i);
});

test('las migraciones sin validar no se ejecutan accidentalmente con la CLI',()=>{
 const files=fs.readdirSync(new URL('../supabase/migrations/',import.meta.url));
 assert.deepEqual(files.filter(f=>f.endsWith('.sql')).sort(),['20261030011202_legaltech_v09_connected_pilot.sql','20261030011326_legaltech_v09_policy_recursion_fix.sql','20261030013151_legaltech_v010_legal_library.sql','20261030013319_legaltech_v010_citation_revision_lock.sql','20261030015654_legaltech_v011_case_import_and_judgments.sql','20261030191902_legaltech_v012_judgment_reviews.sql','20261030200753_legaltech_v013_decision_sheets.sql','20261030201559_legaltech_v014_case_tasks.sql','20261030231907_legaltech_v015_agenda_alerts.sql','20261030233017_legaltech_v016_document_workflow.sql','20261030235622_legaltech_v017_marketing_private.sql','20261031001302_legaltech_v018_marketing_followup.sql','20261031002251_legaltech_v019_case_assistant.sql','20261031003136_legaltech_v019_evidence_source_context.sql','20261031004320_legaltech_v020_writing_workshop.sql','20261031004617_legaltech_v020_reference_labels.sql','20261031010717_legaltech_v020_explicit_review_confirmation.sql','20261031013030_legaltech_v021_portal_gate_and_access_audit.sql','20261031013115_legaltech_v021_private_default_deny.sql','20261031145614_legaltech_v022_case_chat_and_client_portal.sql','20261031154320_legaltech_v023_professional_workspace_and_client_accounts.sql','20261031162043_legaltech_v024_private_client_invites_and_recovery.sql','20261102152113_legaltech_v025_cpnu_judicial_sync_pilot.sql','20261102152519_legaltech_v025_network_extension_namespace.sql','20261102171638_legaltech_v026_judicial_pdf_archive_bridge.sql','20261102173527_legaltech_v027_cgp_days_calculator_and_approval.sql','20261102233516_legaltech_v028_private_live_alert_center.sql','20261103013740_legaltech_v029_cpaca_initial_response_term.sql','20261103014452_legaltech_v030_cpaca_judgment_appeal_term.sql','20261103015906_legaltech_v031_private_document_search.sql','20261103020554_legaltech_v032_document_page_preview.sql','20261103185639_legaltech_v033_resumable_pdf_reading.sql','20261104173340_legaltech_v034_time_tracking_and_office_workspace.sql','20261104175624_legaltech_v035_private_staff_activation.sql','20261104182858_legaltech_v036_team_permissions_and_audit.sql','20261105004103_legaltech_v037_process_quality_review.sql','20261105010330_legaltech_v038_registry_corrections.sql','20261105011520_legaltech_v039_case_parties_and_amount.sql','20261105012530_legaltech_v040_case_responsible_and_state.sql','20261105013600_legaltech_v041_real_case_operations_board.sql','20261105014827_legaltech_v042_real_document_review_queue.sql','20261105133940_legaltech_v043_document_classification_and_history.sql','20261105135720_legaltech_v044_clean_operational_scope.sql','20261105141756_legaltech_v045_retire_verified_legacy_fixture.sql','20261119171155_legaltech_correct_archived_judgment_summary.sql','20261203070000_legaltech_v046_hearing_calendar.sql','20261203110000_legaltech_v047_event_evidence.sql','20261203113000_legaltech_v048_deadline_evidence.sql','20261203123000_legaltech_v049_storage_metadata_match.sql','20261203163000_legaltech_v050_manual_deadline_revision.sql','20261203170000_legaltech_v051_judicial_calendar_chiquinquira.sql','20261203173000_legaltech_v052_case_title_history.sql']);
 const proposal=fs.readFileSync(new URL('../db/proposals/006_v06_secure_auth_rls_NO_DESPLEGAR.sql',import.meta.url),'utf8');
 assert.match(proposal,/CREATE TABLE IF NOT EXISTS public\.lt6_staff/);
});
