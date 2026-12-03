import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {manualTermControls} from '../fixtures/manual-term-controls.mjs';
import {normalizeTermInput} from '../../../src/term-calendar.mjs';
const {testTotp}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/verify-native-restore.mjs').href);
const admin=process.env.SERVICE_KEY;
const a='http://127.0.0.1:21681',rest='http://127.0.0.1:21682',store='http://127.0.0.1:21683';
const firm=randomUUID(), cid=randomUUID(), doc=randomUUID(), cl=randomUUID();
const docket='99999000000020300000100', secondImportedCase=randomUUID(), incompleteCase=randomUUID();
const file=Buffer.from('%PDF-1.7\n777 Legaltech documento QA exclusivamente ficticio\n');
const path=firm+'/'+cid+'/'+doc+'/qa-restoration.pdf';
const expected=createHash('sha256').update(file).digest('hex');
const email='qa-portal@example.invalid',password=randomBytes(24).toString('hex');
async function call(base,path,method='GET',body,token,extraHeaders={}){
 const response=await fetch(base+path,{method,headers:{'Content-Type':Buffer.isBuffer(body)?'application/pdf':'application/json',
  ...(token?{Authorization:'Bearer '+token}:{}),...(Buffer.isBuffer(body)?{'x-upsert':'false'}:{}),...extraHeaders},
  ...(body===undefined?{}:{body:Buffer.isBuffer(body)?body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok){
  let code='';try{const m=await response.json();code=String(m.code??m.error_code??'');}catch{}
  throw Error(path.split('?')[0]+' HTTP '+response.status+(code?' '+code:''));
 }
 if(response.status===204||response.headers.get('content-length')==='0')return null;
 return response.headers.get('content-type')?.includes('application/pdf')?Buffer.from(await response.arrayBuffer()):response.json();
}
const login=(userEmail=email,userPassword=password)=>call(a,'/token?grant_type=password','POST',{email:userEmail,password:userPassword});
const logout=(token)=>call(a,'/logout?scope=local','POST',undefined,token);
function seed(sql){
 execFileSync('psql',['-h','127.0.0.1','-p',process.env.POSTGRES_PORT,'-U','supabase_admin','-d','postgres','--no-psqlrc','-v','ON_ERROR_STOP=1','-c',sql],{stdio:'pipe'});
}
async function enterQaAccount(q){
 const outer=await login(q.email,q.password);
 const opened=await call(rest,'/rpc/lt21_open_portal','POST',{},outer.access_token);
 assert.equal(opened.user_id,q.id);
 await logout(outer.access_token);
 const inner=await login(q.email,q.password);
 const factor=await call(a,'/factors','POST',{factor_type:'totp',friendly_name:'Prueba ficticia'},inner.access_token);
 const c=await call(a,'/factors/'+factor.id+'/challenge','POST',{},inner.access_token);
 const verified=await call(a,'/factors/'+factor.id+'/verify','POST',{challenge_id:c.id,code:testTotp(factor.totp.secret)},inner.access_token);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[]);
 const access=await call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:opened.event_id},verified.access_token);
 assert.equal(access.user_id,q.id);
 q.totpSecret=factor.totp.secret;
 return verified.access_token;
}
async function verifyRoleWorkflow(owner,ownerToken){
 const otherFirm=randomUUID(), otherClient=randomUUID(), otherCase=randomUUID();
 const specs=[
  ['auxiliar',firm,cid,['administrativo','trabajo']],
  ['secretaria',firm,cid,['administrativo']],
  ['abogado',firm,null,[]],
  ['abogado',otherFirm,otherCase,[]],
 ];
 const profiles=[];
 for(const [index,[role,belongsTo,caseSeen,classes]] of specs.entries()){
  const loginEmail='qa-rol-'+index+'@example.invalid';
  const loginPassword=randomBytes(24).toString('hex');
  const user=await call(a,'/admin/users','POST',{email:loginEmail,password:loginPassword,email_confirm:true},admin);
  assert.match(user.id,/^[a-f0-9-]{36}$/);
  profiles.push({role,belongsTo,caseSeen,classes,id:user.id,email:loginEmail,password:loginPassword,
    name:['Auxiliar QA','Secretaría QA','Abogado no asignado QA','Abogado segunda firma QA'][index]});
 }
 const other=profiles.at(-1);
 seed(`INSERT INTO public.lt6_firms(id,name) VALUES ('${otherFirm}','Segunda firma ficticia');
 ${profiles.map(q=>`INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role) VALUES ('${q.id}','${q.belongsTo}','${q.name}','${q.role}');`).join('\n')}
 INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by) VALUES ('${otherClient}','${otherFirm}','Segundo cliente ficticio','${other.id}');
 INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id) VALUES ('${otherCase}','${otherFirm}','${otherClient}','Expediente de la segunda firma','otro','${other.id}');
 ${profiles.slice(0,2).map(q=>`INSERT INTO public.lt6_members(firm_id,case_id,user_id,assigned_by) VALUES ('${firm}','${cid}','${q.id}','${owner}');`).join('\n')}`);
 for(const classification of ['administrativo','trabajo','secreto_profesional']){
  const id=randomUUID(), object=[firm,cid,id,'qa-clase.pdf'].join('/');
  await call(rest,'/lt6_documents','POST',{id,firm_id:firm,case_id:cid,title:'PDF ficticio '+classification,classification,
   object_path:object,mime_type:'application/pdf',size_bytes:file.length,sha256:expected,created_by:owner},ownerToken);
  await call(store,'/object/777-legaltech-v06/'+object,'POST',file,ownerToken);
 }
 const expectedOwner=['administrativo','reservado','secreto_profesional','trabajo'];
 const records=await call(rest,'/lt6_documents?select=classification&order=classification','GET',undefined,ownerToken);
 assert.deepEqual(records.map(d=>d.classification),expectedOwner);
 const citation=(await call(rest,'/lt6_documents?select=id&case_id=eq.'+cid+'&classification=eq.administrativo','GET',undefined,ownerToken))[0].id;
 const batch=randomUUID(), otherBatch=randomUUID();
 seed(`INSERT INTO public.lt11_import_batches(id,firm_id,source_name,source_sha256,source_rows,matter_count,created_by)
  VALUES ('${batch}','${firm}','Matriz ficticia QA','${expected}',1,1,'${owner}'),
         ('${otherBatch}','${otherFirm}','Matriz ficticia segunda firma','${expected}',0,1,'${other.id}');
 INSERT INTO public.lt11_case_registry(case_id,firm_id,batch_id,source_key,claimant_label,control_label,retrieval_status,docket_raw,dockets)
  VALUES ('${cid}','${firm}','${batch}','qa-ficha','Expediente importado ficticio QA','Control ficticio','por_verificar','${docket}',ARRAY['${docket}']),
         ('${otherCase}','${otherFirm}','${otherBatch}','qa-segunda','Proceso importado de otra firma QA','Control independiente','por_buscar','${docket}',ARRAY['${docket}']);
 INSERT INTO public.lt11_source_rows(firm_id,batch_id,case_id,sheet_name,row_number,original_cells)
  VALUES ('${firm}','${batch}','${cid}','Hoja ficticia',2,'{"origen":"Nombre sin modificar del informe QA"}');`);
 const active=[];
 let hearingEvidence;
 try{
  for(const profile of profiles){
   const token=await enterQaAccount(profile);
   active.push(token);
   const cases=await call(rest,'/lt6_cases?select=id','GET',undefined,token);
   assert.deepEqual(cases,profile.caseSeen?[{id:profile.caseSeen}]:[]);
   const files=await call(rest,'/lt6_documents?select=classification,object_path&order=classification','GET',undefined,token);
   assert.deepEqual(files.map(d=>d.classification),profile.classes);
   for(const d of files)assert.deepEqual(await call(store,'/object/authenticated/777-legaltech-v06/'+d.object_path,'GET',undefined,token),file);
  }
  const [aux,sec]=profiles;
  const [auxToken,secToken]=active;
  for(const token of active)await assert.rejects(call(rest,'/rpc/lt52_case_title','POST',{p_action:'history',p_case:cid},token),/HTTP 403 42501/);
  const importedTitle=await call(rest,'/rpc/lt52_case_title','POST',{p_action:'history',p_case:cid},ownerToken);
  assert.equal(importedTitle.imported,true);
  assert.equal(importedTitle.editable,false);
  assert.equal(importedTitle.entries.length,2);
  await assert.rejects(call(rest,'/rpc/lt52_case_title','POST',{p_action:'save',p_case:cid,p_revision:2,
   p_request:randomUUID(),p_expected_title:importedTitle.title,p_title:'No alterar el asunto importado',p_reason:'Ficha de prueba no editable'},ownerToken),/HTTP 403 42501/);
  console.log('Asunto de expediente: solo titular, historial conservado, duplicados de solicitud y revisión antigua controlados; importados protegidos.');
  const docketQuery='/lt11_case_registry?select=case_id&dockets=cs.'+encodeURIComponent('{'+docket+'}');
  for(const ownStaffToken of [auxToken,secToken]){
   assert.deepEqual(await call(rest,docketQuery,'GET',undefined,ownStaffToken),[{case_id:cid}]);
  }
  assert.deepEqual(await call(rest,docketQuery,'GET',undefined,active[2]),[]);
  assert.deepEqual(await call(rest,docketQuery,'GET',undefined,active[3]),[{case_id:otherCase}]);
  for(const token of active){
   await assert.rejects(call(rest,'/rpc/lt39_case_profile','POST',{p_action:'get',p_data:{case_id:cid}},token),/HTTP 403 42501/);
  }
  await assert.rejects(call(rest,'/rpc/lt39_case_profile','POST',{p_action:'get',p_data:{case_id:cid}},ownerToken),/HTTP 403 42501/);
  const day='2030-02-05', due='2030-02-12', deadline=randomUUID();
  const eventId=randomUUID();
  const event={id:eventId,firm_id:firm,case_id:cid,event_on:day,kind:'notificacion',summary:'Notificación de prueba ficticia',
    classification:'administrativo',created_by:sec.id,evidence_id:citation};
  await call(rest,'/lt7_events','POST',event,secToken);
  const eventQuery='/lt7_events?select=id,evidence:lt6_documents(id,object_path,sha256)&id=eq.'+eventId;
  const [linked]=await call(rest,eventQuery,'GET',undefined,auxToken);
  assert.equal(linked.evidence.id,citation);
  assert.equal(linked.evidence.sha256,expected);
  assert.deepEqual(await call(store,'/object/authenticated/777-legaltech-v06/'+linked.evidence.object_path,'GET',undefined,secToken),file);
  for(const token of active.slice(2))assert.deepEqual(await call(rest,eventQuery,'GET',undefined,token),[]);
  await assert.rejects(call(rest,'/lt7_events','POST',{...event,id:randomUUID(),evidence_id:doc},secToken),/HTTP 400 23514/);
  await assert.rejects(call(rest,'/lt7_events','POST',{...event,id:randomUUID(),case_id:otherCase,evidence_id:citation},secToken),/HTTP 400 23514/);
  await assert.rejects(call(rest,'/lt7_events','POST',{...event,id:randomUUID(),created_by:owner,evidence_id:doc},ownerToken),/HTTP 400 23514/);
  const pendingId=randomUUID(), pendingPath=[firm,cid,pendingId,'qa-pendiente.pdf'].join('/');
  const pending={id:pendingId,firm_id:firm,case_id:cid,title:'Carga ficticia pendiente',classification:'administrativo',
   object_path:pendingPath,mime_type:'application/pdf',size_bytes:file.length,sha256:expected,created_by:owner};
  const maximum=5*1024*1024;
 seed(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='777-legaltech-v06' AND file_size_limit=5242880 AND allowed_mime_types @> ARRAY['application/pdf']::text[] AND NOT allowed_mime_types @> ARRAY['image/gif']::text[]) THEN RAISE EXCEPTION 'Límites del bucket no corresponden'; END IF; END $$;`);
  for(const invalid of [{mime_type:'image/gif'},{size_bytes:maximum+1}]){
   await assert.rejects(call(rest,'/lt6_documents','POST',{...pending,...invalid},ownerToken),/HTTP 400 23514/);
  }
  await call(rest,'/lt6_documents','POST',pending,ownerToken);
  for(const [mime,content,expectedStatus] of [
   ['image/gif',Buffer.from('GIF89a formato de ensayo'),415],
   ['application/pdf',Buffer.alloc(maximum+1,32),413],
  ]){
   const response=await fetch(store+'/object/777-legaltech-v06/'+pendingPath,{method:'POST',
    headers:{'Content-Type':mime,Authorization:'Bearer '+ownerToken,'x-upsert':'false'},body:content,
    redirect:'error',signal:AbortSignal.timeout(15000)});
   const result=await response.json();
   if(!response.ok){
    assert.equal(String(result.statusCode??response.status),String(expectedStatus),'Validación de Storage '+mime+': '+String(result.code??response.status));
   }else{
    assert.equal(expectedStatus,413,'El formato incompatible debe ser rechazado por Storage');
    console.log('El Storage oficial local aceptó un archivo que excede por un byte el límite configurado. Se comprueba que el objeto no queda disponible.');
   }
   await assert.rejects(call(store,'/object/authenticated/777-legaltech-v06/'+pendingPath,'GET',undefined,ownerToken),/HTTP (?:400|404)/);
  }
  console.log('Base y Storage: metadatos inválidos rechazados; ningún objeto que no coincide se puede descargar o enlazar.');
  await assert.rejects(call(rest,'/lt7_events','POST',{...event,id:randomUUID(),evidence_id:pendingId},secToken),/HTTP 400 23514/);
  console.log('Notificación administrativa: mismo expediente y clasificación, descarga privada verificada, sin visibilidad para cuentas no asignadas.');
  const proposal={id:deadline,firm_id:firm,case_id:cid,title:'Término ficticio',trigger_on:'2030-02-06',due_on:due,
    rule_reference:'Solo para ensayo',created_by:aux.id,notification_id:eventId,accountable_lawyer_id:aux.id};
  await assert.rejects(call(rest,'/lt6_deadlines','POST',{...proposal,trigger_on:null},auxToken),/HTTP 400 23514/);
  await assert.rejects(call(rest,'/lt6_deadlines','POST',{...proposal,notification_id:randomUUID()},auxToken),/HTTP 400 23514/);
  await call(rest,'/lt6_deadlines','POST',proposal,auxToken);
  const deadlineFields='notification_id,accountable_lawyer_id,trigger_on,due_on';
  const proposalQuery='/lt6_deadlines?select='+deadlineFields+'&id=eq.'+deadline;
  assert.deepEqual(await call(rest,proposalQuery,'GET',undefined,secToken),
    [{notification_id:eventId,accountable_lawyer_id:owner,trigger_on:'2030-02-06',due_on:due}]);
  for(const token of active.slice(2))assert.deepEqual(await call(rest,proposalQuery,'GET',undefined,token),[]);
  console.log('Término propuesto: notificación y fecha base diferenciadas, titular fijado por la base y revisión jurídica aún pendiente.');
  const reviewPath='/lt6_deadlines?select=reviewed_by,reviewed_at&id=eq.'+deadline;
  const reviewStamp=new Date().toISOString();
  const representation={Prefer:'return=representation'};
  for(const [staffId,staffToken] of [[aux.id,auxToken],[sec.id,secToken]]){
   assert.deepEqual(await call(rest,reviewPath,'GET',undefined,staffToken),[{reviewed_by:null,reviewed_at:null}]);
   assert.deepEqual(await call(rest,reviewPath,'PATCH',{reviewed_by:staffId,reviewed_at:reviewStamp},staffToken,representation),[]);
  }
  await assert.rejects(call(rest,'/lt6_deadlines','POST',{...proposal,id:randomUUID(),
    reviewed_by:aux.id,reviewed_at:reviewStamp},auxToken),/HTTP 403 42501/);
  const before=await call(rest,reviewPath,'GET',undefined,ownerToken);
  assert.deepEqual(before,[{reviewed_by:null,reviewed_at:null}]);
  const [reviewed]=await call(rest,reviewPath,'PATCH',{reviewed_by:owner,reviewed_at:reviewStamp},ownerToken,representation);
  assert.equal(reviewed.reviewed_by,owner);
  assert.ok(Number.isFinite(Date.parse(reviewed.reviewed_at)));
  for(const staffToken of [auxToken,secToken]){
   assert.deepEqual(await call(rest,reviewPath,'GET',undefined,staffToken),[reviewed]);
  }
  console.log('Validación acreditada: secretaría y auxiliar pueden leer la propuesta, no aprobarla; el abogado deja autor y hora visibles para ambas cuentas.');
  const revisable=randomUUID(), rpc='/rpc/lt50_manual_deadline';
  const rectification={p_action:'rectify',p_id:revisable,p_revision:0,p_request:randomUUID(),
    p_trigger_on:'2030-02-07',p_due_on:'2030-02-11',p_reason:'Corrección de la fecha ficticia con soporte'};
  const inspect={p_action:'history',p_id:revisable};
  const visibleRevision='/lt6_deadlines?select=date_revision,notification_id,trigger_on,due_on,reviewed_by,reviewed_at&id=eq.'+revisable;
  const linkedReview={p_action:'review',p_id:revisable,p_revision:0};
  await assert.rejects(call(rest,'/lt6_deadlines','POST',{...proposal,id:randomUUID(),date_revision:1},auxToken),/HTTP 400 23514/);
  await call(rest,'/lt6_deadlines','POST',{...proposal,id:revisable},auxToken);
  for(const token of active.slice(2))await assert.rejects(call(rest,rpc,'POST',inspect,token),/HTTP 403 42501/);
  for(const token of [auxToken,secToken]){
    assert.deepEqual(await call(rest,rpc,'POST',inspect,token),{revision:0,entries:[]});
    await assert.rejects(call(rest,rpc,'POST',rectification,token),/HTTP 403 42501/);
  }
  assert.deepEqual(await call(rest,rpc,'POST',linkedReview,ownerToken),{revision:0});
  const [older]=await call(rest,visibleRevision,'GET',undefined,ownerToken);
  assert.equal(older.reviewed_by,owner);
  assert.deepEqual(await Promise.all([
    call(rest,rpc,'POST',rectification,ownerToken),call(rest,rpc,'POST',rectification,ownerToken)
  ]),[{revision:1},{revision:1}]);
  const [pendingRevision]=await call(rest,visibleRevision,'GET',undefined,secToken);
  assert.deepEqual(pendingRevision,{date_revision:1,notification_id:eventId,trigger_on:'2030-02-07',due_on:'2030-02-11',reviewed_by:null,reviewed_at:null});
  const agendaVersion=async from=>call(rest,'/rpc/lt15_agenda_list','POST',{
    p_from:from,p_to:from,p_case:cid,p_mine:false,p_kind:'termino'
  },secToken);
  assert.equal((await agendaVersion(due)).filter(t=>t.source_id===revisable).length,0);
  const activeTerm=(await agendaVersion(rectification.p_due_on)).filter(t=>t.source_id===revisable);
  assert.equal(activeTerm.length,1);
  assert.equal(activeTerm[0].unreviewed,true);
  await assert.rejects(call(rest,rpc,'POST',linkedReview,ownerToken),/HTTP (?:409|500) 40001/);
  await assert.rejects(call(rest,'/lt6_deadlines?id=eq.'+revisable,'PATCH',{reviewed_by:owner,reviewed_at:reviewStamp},ownerToken),/HTTP 403 42501/);
  const revisionHistory=await call(rest,rpc,'POST',inspect,secToken);
  assert.equal(revisionHistory.entries.length,1);
  assert.equal(revisionHistory.entries[0].previous_due_on,due);
  assert.equal(revisionHistory.entries[0].previous_trigger_on,'2030-02-06');
  assert.equal(revisionHistory.entries[0].previous_reviewed_by,owner);
  assert.equal(revisionHistory.entries[0].previous_reviewed_at,older.reviewed_at);
  assert.equal(revisionHistory.entries[0].reason,rectification.p_reason);
  assert.deepEqual(await call(rest,rpc,'POST',{...linkedReview,p_revision:1},ownerToken),{revision:1});
  assert.equal((await call(rest,visibleRevision,'GET',undefined,secToken))[0].reviewed_by,owner);
  const closeRevision={...linkedReview,p_action:'close',p_revision:1,p_reason:'Cierre de la rectificación ficticia'};
  await assert.rejects(call(rest,rpc,'POST',{...closeRevision,p_revision:0},ownerToken),/HTTP (?:409|500) 40001/);
  await assert.rejects(call(rest,'/lt6_deadlines?id=eq.'+revisable,'PATCH',{completed_by:owner,completed_at:new Date().toISOString(),
    completion_note:closeRevision.p_reason},ownerToken),/HTTP 403 42501/);
  assert.deepEqual(await call(rest,rpc,'POST',closeRevision,ownerToken),{revision:1});
  await assert.rejects(call(rest,rpc,'POST',{...rectification,p_revision:1,p_request:randomUUID()},ownerToken),/HTTP 403 42501/);
  console.log('Rectificación de término: una única versión vigente, historial y revisión anterior conservados, revisión obsoleta rechazada.');
  const task=randomUUID(), title='Cotejar notificación de prueba';
  const taskData={task_id:task,firm_id:firm,case_id:cid,assignee_id:aux.id,title,due_on:due};
  await call(rest,'/lt14_task_versions','POST',{...taskData,change_note:'Asignación ficticia',created_by:owner},ownerToken);
  const listTasks=(token)=>call(rest,'/rpc/lt14_list_tasks','POST',{p_case:cid,p_assignee:aux.id},token);
  const assigned=await listTasks(auxToken);
  assert.equal(assigned.length,1);
  assert.equal(assigned[0].task_id,task);
  assert.equal(assigned[0].status,'pendiente');
  assert.equal(assigned[0].revision,1);
  await call(rest,'/lt14_task_versions','POST',{...taskData,previous_id:assigned[0].id,
    change_note:'Cotejo ficticio completado',created_by:aux.id,status:'completada'},auxToken);
  const completed=await listTasks(ownerToken);
  assert.equal(completed.length,1);
  assert.equal(completed[0].task_id,task);
  assert.equal(completed[0].status,'completada');
  assert.equal(completed[0].revision,2);
  // An administrative task is visible to both assigned staff, but only its current
  // assignee should receive it in their personal queue and personal calendar.
  const transferId=randomUUID();
  const transfer={task_id:transferId,firm_id:firm,case_id:cid,assignee_id:aux.id,
    title:'Organizar constancia de ensayo',due_on:due,classification:'administrativo'};
  const taskQueue=(token,user)=>call(rest,'/rpc/lt14_list_tasks','POST',
    {p_case:cid,p_assignee:user,p_status:'pendiente'},token);
  const myAgenda=token=>call(rest,'/rpc/lt15_agenda_list','POST',
    {p_case:cid,p_mine:true,p_kind:'tarea',p_from:due,p_to:due},token);
  const personalQueue=async(token,user,count)=>{
   const [queue,agenda]=await Promise.all([taskQueue(token,user),myAgenda(token)]);
   assert.deepEqual(queue.map(row=>row.task_id),count?[transferId]:[]);
   assert.deepEqual(agenda.map(row=>row.source_id),count?[transferId]:[]);
   return queue;
  };
  await call(rest,'/lt14_task_versions','POST',{...transfer,change_note:'Asignación administrativa original',created_by:owner},ownerToken);
  const [original]=await personalQueue(auxToken,aux.id,1);
  await personalQueue(secToken,sec.id,0);
  await call(rest,'/lt14_task_versions','POST',{...transfer,assignee_id:sec.id,previous_id:original.id,
    change_note:'Reasignación a secretaría',created_by:owner},ownerToken);
  await personalQueue(auxToken,aux.id,0);
  const [reassigned]=await personalQueue(secToken,sec.id,1);
  assert.equal(reassigned.assignee_id,sec.id);
  assert.equal(reassigned.revision,2);
  assert.equal(reassigned.previous_id,original.id);
  const history=await call(rest,'/lt14_task_versions?select=revision,assignee_id,created_by,change_note&task_id=eq.'+
    transferId+'&order=revision.asc','GET',undefined,ownerToken);
  assert.deepEqual(history,[
    {revision:1,assignee_id:aux.id,created_by:owner,change_note:'Asignación administrativa original'},
    {revision:2,assignee_id:sec.id,created_by:owner,change_note:'Reasignación a secretaría'},
  ]);
  await call(rest,'/lt14_task_versions','POST',{...transfer,assignee_id:sec.id,previous_id:reassigned.id,
    change_note:'Constancia de secretaría archivada',created_by:sec.id,status:'completada'},secToken);
  await personalQueue(secToken,sec.id,0);
  console.log('Reasignación efectiva: sale de pendientes y agenda del auxiliar, entra en secretaría, conserva historial y sale al cerrar.');

  await call(rest,'/lt6_deadlines?id=eq.'+deadline,'PATCH',{completed_by:owner,completed_at:new Date().toISOString(),
    completion_note:'Se verificó la constancia de prueba'},ownerToken);
  const closed=await call(rest,'/lt6_deadlines?select=reviewed_by,completed_by,completion_note&id=eq.'+deadline,'GET',undefined,auxToken);
  assert.deepEqual(closed,[{reviewed_by:owner,completed_by:owner,completion_note:'Se verificó la constancia de prueba'}]);
  const hearingId=randomUUID(), originDay='2030-02-10', revisedDay='2030-02-11';
  const initial={hearing_id:hearingId,case_id:cid,responsible_id:sec.id,citation_id:citation,
    title:'Audiencia ficticia',starts_at:'2030-02-11T04:30:00Z',modality:'virtual',change_note:'Citación de prueba registrada'};
  const versions=token=>call(rest,'/lt46_hearing_versions?hearing_id=eq.'+hearingId+'&order=revision.asc','GET',undefined,token);
  const hearingAgenda=(day,token,mine=false)=>call(rest,'/rpc/lt46_list_hearing_agenda','POST',
    {p_from:day,p_to:day,p_case:cid,p_mine:mine},token);
  await call(rest,'/lt46_hearing_versions','POST',initial,ownerToken);
  const [first]=await versions(ownerToken);
  assert.equal(first.revision,1);
  assert.equal(first.citation_id,citation);
  assert.equal((await hearingAgenda(originDay,secToken,true))[0].hearing_id,hearingId);
  assert.deepEqual(await hearingAgenda(revisedDay,secToken,true),[]);
  assert.deepEqual(await hearingAgenda(originDay,active[2]),[]);
  assert.deepEqual(await hearingAgenda(originDay,active[3]),[]);
  const move={...initial,previous_id:first.id,starts_at:'2030-02-11T05:30:00Z',change_note:'Nueva citación ficticia'};
  await call(rest,'/lt46_hearing_versions','POST',move,ownerToken);
  assert.deepEqual(await hearingAgenda(originDay,secToken,true),[]);
  const [second]=await hearingAgenda(revisedDay,secToken,true);
  assert.equal(second.revision,2);
  assert.equal(second.previous_id,first.id);
  assert.equal(second.created_by,owner);
  await assert.rejects(call(rest,'/lt46_hearing_versions','POST',move,ownerToken),/HTTP 500 40001/);
  await call(rest,'/lt46_hearing_versions','POST',{...move,previous_id:second.id,status:'cancelada',
    change_note:'Cancelación de la cita ficticia'},ownerToken);
  assert.deepEqual(await hearingAgenda(revisedDay,secToken,true),[]);
  const historyRows=await versions(secToken);
  assert.deepEqual(historyRows.map(x=>[x.revision,x.status]),[[1,'programada'],[2,'programada'],[3,'cancelada']]);
  hearingEvidence={id:hearingId,citation,history:historyRows.map(x=>[x.id,x.created_by,x.starts_at,x.status])};
  console.log('Audiencias: nueva fecha según zona Bogotá, versión anterior conservada, reprogramación sin duplicar, cancelación y visibilidad por rol.');

  await call(rest,'/lt6_members?case_id=eq.'+cid+'&user_id=eq.'+aux.id,'DELETE',undefined,ownerToken);
  assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,auxToken),[]);
  assert.deepEqual(await call(rest,'/lt6_documents?select=id','GET',undefined,auxToken),[]);
  assert.deepEqual(await call(rest,'/lt6_deadlines?select=id','GET',undefined,auxToken),[]);
  assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,secToken),[{id:cid}]);
  assert.deepEqual(await versions(auxToken),[]);
  console.log('Cinco cuentas con TOTP y dos firmas: visibilidad por rol y clasificación, descarga autorizada, notificación, término revisado y cerrado, tarea completada y retiro efectivo de asignación sin afectar a secretaría.');
  return {hearing:hearingEvidence,eventId,deadline,revisable,staff:{email:sec.email,password:sec.password,totpSecret:sec.totpSecret},
    assistant:{id:aux.id,email:aux.email,password:aux.password,totpSecret:aux.totpSecret}};
 }finally{
  await Promise.all(active.map(token=>logout(token)));
 }
}
try{
 const account=await call(a,'/admin/users','POST',{email,password,email_confirm:true},admin);
 assert.match(account.id,/^[a-f0-9-]{36}$/);
 execFileSync('psql',['-h','127.0.0.1','-p',process.env.POSTGRES_PORT,'-U','supabase_admin','-d','postgres','--no-psqlrc','-v','ON_ERROR_STOP=1','-c',`
 INSERT INTO public.lt6_firms(id,name) VALUES ('${firm}','Firma ficticia');
 INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role) VALUES ('${account.id}','${firm}','Abogado QA','abogado');
 INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by) VALUES ('${cl}','${firm}','Cliente ficticio','${account.id}');
 INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id) VALUES ('${cid}','${firm}','${cl}','Expediente ficticio','otro','${account.id}');
 INSERT INTO public.lt6_members(firm_id,case_id,user_id,assigned_by) VALUES ('${firm}','${cid}','${account.id}','${account.id}') ON CONFLICT DO NOTHING;
 `],{stdio:'pipe'});

 const outer=await login();
 const opened=await call(rest,'/rpc/lt21_open_portal','POST',{},outer.access_token);
 assert.equal(opened.user_id,account.id);assert.ok(opened.body_html.length>1000);
 await logout(outer.access_token);
 const inner=await login();
 const factor=await call(a,'/factors','POST',{factor_type:'totp',friendly_name:'Prueba ficticia'},inner.access_token);
 const c=await call(a,'/factors/'+factor.id+'/challenge','POST',{},inner.access_token);
 const verified=await call(a,'/factors/'+factor.id+'/verify','POST',{challenge_id:c.id,code:testTotp(factor.totp.secret)},inner.access_token);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[]);
 const enter=await call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:opened.event_id},verified.access_token);
 assert.equal(enter.user_id,account.id);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[{id:cid}]);
 const titleRpc='/rpc/lt52_case_title',titleHistory={p_action:'history',p_case:cid};
 const titleCorrection={p_action:'save',p_case:cid,p_revision:0,p_expected_title:'Expediente ficticio',
   p_request:randomUUID(),p_title:'Asunto temporal corregido',p_reason:'Rectificación de asunto en expediente sintético'};
 assert.deepEqual(await call(rest,titleRpc,'POST',titleHistory,verified.access_token),
   {revision:0,title:'Expediente ficticio',editable:true,imported:false,entries:[]});
 await assert.rejects(call(rest,'/lt6_cases?id=eq.'+cid,'PATCH',{title:'Intento de edición directa'},verified.access_token),/HTTP 403 42501/);
 assert.deepEqual(await Promise.all([
  call(rest,titleRpc,'POST',titleCorrection,verified.access_token),call(rest,titleRpc,'POST',titleCorrection,verified.access_token)
 ]),[{revision:1},{revision:1}]);
 await assert.rejects(call(rest,titleRpc,'POST',{...titleCorrection,p_request:randomUUID()},verified.access_token),/HTTP (?:409|500) 40001/);
 const retained=await call(rest,titleRpc,'POST',titleHistory,verified.access_token);
 assert.equal(retained.entries.length,1);
 assert.equal(retained.entries[0].actor_id,account.id);
 assert.equal(retained.entries[0].previous_title,'Expediente ficticio');
 assert.equal(retained.title,'Asunto temporal corregido');
 assert.deepEqual(await call(rest,titleRpc,'POST',{...titleCorrection,p_revision:1,p_request:randomUUID(),
   p_expected_title:retained.title,p_title:'Expediente ficticio',p_reason:'Restablecer el nombre del ensayo aislado'},verified.access_token),{revision:2});
 await call(rest,'/lt6_documents','POST',{id:doc,firm_id:firm,case_id:cid,title:'PDF de ensayo',classification:'reservado',
   object_path:path,mime_type:'application/pdf',size_bytes:file.length,sha256:expected,created_by:account.id},verified.access_token);
 await call(store,'/object/777-legaltech-v06/'+path,'POST',file,verified.access_token);
 const bytes=await call(store,'/object/authenticated/777-legaltech-v06/'+path,'GET',undefined,verified.access_token);
 assert.deepEqual(bytes,file);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),expected);
 const {hearing,eventId,deadline,revisable,staff,assistant}=await verifyRoleWorkflow(account.id,verified.access_token);
 const from=new Date(Date.now()-86400000).toISOString(), until=new Date(Date.now()+86400000).toISOString();
 await assert.rejects(call(rest,'/rpc/lt21_access_report','POST',{p_from:from,p_until:until},verified.access_token),/HTTP 403 42501/);
 await assert.rejects(call(rest,'/rpc/lt36_team_access','POST',{p_action:'history'},verified.access_token),/HTTP 403 42501/);

 // Keep operational role tests on a regular lawyer. Give only the test portal
 // account its actual administrative entitlement after those tests.
 seed(`INSERT INTO lt_private.lt17_access_grants(user_id,firm_id,access_role)
       VALUES ('${account.id}','${firm}','administrador')`);

 await logout(verified.access_token);
 // Advance only two disposable fixture rows instead of waiting for the wall clock.
 const expiryOuter=await login();
 const expiryOpened=await call(rest,'/rpc/lt21_open_portal','POST',{},expiryOuter.access_token);
 assert.match(expiryOpened.event_id,/^[a-f0-9-]{36}$/);
 await logout(expiryOuter.access_token);
 seed(`UPDATE lt_private.lt21_access_events SET occurred_at=clock_timestamp()-interval '31 minutes'
       WHERE id='${expiryOpened.event_id}' AND user_id='${account.id}' AND stage='portal_open'`);
 const expiryInner=await login();
 const expiryChallenge=await call(a,'/factors/'+factor.id+'/challenge','POST',{},expiryInner.access_token);
 const expiryVerified=await call(a,'/factors/'+factor.id+'/verify','POST',
  {challenge_id:expiryChallenge.id,code:testTotp(factor.totp.secret)},expiryInner.access_token);
 await assert.rejects(call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:expiryOpened.event_id},expiryVerified.access_token),/HTTP 403 42501/);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,expiryVerified.access_token),[]);
 await logout(expiryVerified.access_token);
 const freshOuter=await login();
 const freshOpen=await call(rest,'/rpc/lt21_open_portal','POST',{},freshOuter.access_token);
 await logout(freshOuter.access_token);
 const freshInner=await login();
 const freshChallenge=await call(a,'/factors/'+factor.id+'/challenge','POST',{},freshInner.access_token);
 const fresh=await call(a,'/factors/'+factor.id+'/verify','POST',
  {challenge_id:freshChallenge.id,code:testTotp(factor.totp.secret)},freshInner.access_token);
 await call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:freshOpen.event_id},fresh.access_token);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,fresh.access_token),[{id:cid}]);
 const sessionId=JSON.parse(Buffer.from(fresh.access_token.split('.')[1],'base64url').toString('utf8')).session_id;
 assert.match(sessionId,/^[a-f0-9-]{36}$/);
 seed(`UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute'
       WHERE id='${sessionId}' AND user_id='${account.id}'`);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,fresh.access_token),[]);
 console.log('Caducidad local: una portada vencida no permite entrar con MFA; una sesión interna vencida no consulta expedientes aunque su token no haya vencido.');

 // Create a same-firm second hit after checking the first case's role boundaries.
 seed(`INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id)
  VALUES ('${secondImportedCase}','${firm}','${cl}','Segundo expediente importado QA','administrativo','${account.id}');
 INSERT INTO public.lt11_case_registry(case_id,firm_id,batch_id,source_key,claimant_label,control_label,retrieval_status,docket_raw,dockets)
  SELECT '${secondImportedCase}',r.firm_id,r.batch_id,'qa-otra-ficha','Segundo expediente importado QA','Control de coincidencia','por_buscar','${docket}',ARRAY['${docket}']
  FROM public.lt11_case_registry r WHERE r.case_id='${cid}';
 INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id)
  VALUES ('${incompleteCase}','${firm}','${cl}','Expediente con radicado incompleto QA','administrativo','${account.id}');
 INSERT INTO public.lt11_case_registry(case_id,firm_id,batch_id,source_key,claimant_label,control_label,retrieval_status,docket_raw)
  SELECT '${incompleteCase}',r.firm_id,r.batch_id,'qa-radicado-incompleto','Expediente con radicado incompleto QA','Control de dato parcial','sin_radicado_completo','99999-000'
  FROM public.lt11_case_registry r WHERE r.case_id='${cid}';
 INSERT INTO public.lt11_source_rows(firm_id,batch_id,case_id,sheet_name,row_number,original_cells)
  SELECT r.firm_id,r.batch_id,'${incompleteCase}','Hoja ficticia',3,'{"radicado":"99999-000"}'
  FROM public.lt11_case_registry r WHERE r.case_id='${cid}';
 UPDATE public.lt11_import_batches SET matter_count=3,source_rows=2 WHERE firm_id='${firm}';
 INSERT INTO public.lt6_deadlines(firm_id,case_id,title,due_on,rule_reference,created_by,reviewed_by,reviewed_at,completed_by,completed_at,completion_note)
  SELECT '${firm}','${secondImportedCase}','Término histórico QA '||i,'2010-01-01'::date+i,'Simulación sin efecto jurídico',
   '${account.id}','${account.id}',now(),'${account.id}',now(),'Cierre del antecedente ficticio' FROM generate_series(1,305)i;`);
 const previewOuter=await login();
 const previewOpened=await call(rest,'/rpc/lt21_open_portal','POST',{},previewOuter.access_token);
 await logout(previewOuter.access_token);
 const previewInner=await login();
 const previewChallenge=await call(a,'/factors/'+factor.id+'/challenge','POST',{},previewInner.access_token);
 const previewAccess=await call(a,'/factors/'+factor.id+'/verify','POST',
  {challenge_id:previewChallenge.id,code:testTotp(factor.totp.secret)},previewInner.access_token);
 const previewToken=previewAccess.access_token;
 await call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:previewOpened.event_id},previewToken);
 try{
  for(const control of manualTermControls){
   const case_id=control.specialty==='otro'?cid:secondImportedCase;
   const params=normalizeTermInput(control.params);
   const body={p_action:'preview',p_data:{case_id,params}};
   const {result}=await call(rest,'/rpc/lt27_terms','POST',body,previewToken);
   await assert.rejects(call(rest,'/rpc/lt27_terms','POST',{...body,p_data:{case_id,params:{...params,calendar_version:'co-judicial-2026-2028-v1'}}},previewToken),/HTTP 400 22023/);
   if(params.first_day)await assert.rejects(call(rest,'/rpc/lt27_terms','POST',{...body,p_data:{case_id,params:{...params,first_day:'2026-07-13',base_on:'2026-07-12'}}},previewToken),/HTTP 400 22023/);
   assert.deepEqual(result.steps.filter(step=>step.included).map(step=>step.day),control.counted,control.id);
   assert.deepEqual(result.steps.filter(step=>step.reasons.some(r=>r.kind==='festivo')).map(step=>step.day),control.holidays,control.id);
   assert.equal(result.due_on,control.counted.at(-1),control.id);
   assert.deepEqual(await call(rest,'/rpc/lt27_terms','POST',{p_action:'list',p_data:{case_id}},previewToken),[]);
   await assert.rejects(call(rest,'/rpc/lt27_terms','POST',{...body,p_data:{case_id:case_id===cid?secondImportedCase:cid,params}},previewToken),/HTTP 400 22023/);
  }
  const oldId=randomUUID(),oldVersion='co-judicial-2026-2028-v1',oldFingerprint='a'.repeat(64);
  const legacy=manualTermControls.find(c=>c.id==='CGP-02');
  const oldParams={...legacy.params,calendar_version:oldVersion};
  const sqlJson=value=>JSON.stringify(value).replaceAll("'","''");
  seed(`INSERT INTO lt_private.lt27_proposals(id,firm_id,case_id,rule_version,params,result,fingerprint,created_by)
    VALUES ('${oldId}','${firm}','${cid}','${legacy.params.rule_version}','${sqlJson(oldParams)}',
    '${sqlJson({calendar_version:oldVersion,due_on:'2026-07-15',steps:[]})}','${oldFingerprint}','${account.id}')`);
  const detail={p_action:'detail',p_data:{proposal_id:oldId}};
  const before=await call(rest,'/rpc/lt27_terms','POST',detail,previewToken);
  assert.equal(before.result.due_on,'2026-07-15');
  await assert.rejects(call(rest,'/rpc/lt27_terms','POST',{
   p_action:'approve',p_data:{proposal_id:oldId,revision:1,fingerprint:oldFingerprint,note:'No guardar esta fecha de un calendario anterior',confirm_review:true}
  },previewToken),/HTTP 400 22023/);
  assert.deepEqual(await call(rest,'/rpc/lt27_terms','POST',detail,previewToken),before);
  console.log('Cotejo manual: el servicio coincide día por día en cuatro ejemplos CGP y CPACA; no guarda propuestas y rechaza especialidades ajenas.');
 }finally{await logout(previewToken);}
 // Structurally valid one-page PDF, generated here; no judicial source is fetched.
 const importedId=randomUUID(),importedPath=[firm,cid,importedId,'qa-clasificacion.pdf'].join('/');
 const stream='0 0 m 100 100 l S';
 const parts=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[];
 for(const [index,part] of parts.entries()){
  offsets.push(pdf.length);pdf+=(index+1)+' 0 obj\n'+part+'\nendobj\n';
 }
 const xref=pdf.length;
 pdf+='xref\n0 5\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
  'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const imported=Buffer.from(pdf,'ascii'),importedSha=createHash('sha256').update(imported).digest('hex');
 seed(`INSERT INTO public.lt11_judgments(id,firm_id,case_id,batch_id,title,document_kind,match_status,source_url,source_docket,source_document_id,source_court,object_path,sha256,size_bytes,page_count,storage_status,downloaded_at,created_by)
  SELECT '${importedId}',r.firm_id,r.case_id,r.batch_id,'Documento sintético para clasificar QA','candidato','pendiente_cotejo',
    'https://www.ramajudicial.gov.co/ensayo-ficticio-no-consultar','${docket}','qa-clasificacion','Despacho ficticio',
    '${importedPath}','${importedSha}',${imported.length},1,'disponible',now(),'${account.id}'
  FROM public.lt11_case_registry r WHERE r.case_id='${cid}';`);
 await call(store,'/object/777-legaltech-sentencias/'+importedPath,'POST',imported,admin);
 if(process.env.QA_FIXTURE)await writeFile(process.env.QA_FIXTURE,JSON.stringify({email,password,totpSecret:factor.totp.secret,doc,cid,path,expected,account:account.id,hearing,eventId,deadline,revisable,staff,assistant,docket,secondImportedCase,incompleteCase,imported:{id:importedId,path:importedPath,sha:importedSha}}),{mode:0o600,flag:'wx'});
 console.log('Flujo real de servicios locales: dos accesos, TOTP, expediente visible tras registrar entrada, PDF privado enviado y descargado con SHA-256 íntegra.');
}catch(e){console.error('Flujo de servicios locales no completado:',String(e.message??e).split('\n')[0]);process.exitCode=1;}
