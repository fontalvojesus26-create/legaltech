import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {testTotp}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/verify-native-restore.mjs').href);
const f=JSON.parse(await readFile(process.env.QA_FIXTURE,'utf8'));
const auth='http://127.0.0.1:21781',rest='http://127.0.0.1:21782',storage='http://127.0.0.1:21783';
async function req(origin,path,method='GET',body,token){
 const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  ...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error(path.split('?')[0]+' HTTP '+r.status);
 if(r.status===204||r.headers.get('content-length')==='0')return null;
 return r.headers.get('content-type')?.includes('application/pdf')?Buffer.from(await r.arrayBuffer()):r.json();
}
const login=()=>req(auth,'/token?grant_type=password','POST',{email:f.email,password:f.password});
const logout=token=>req(auth,'/logout?scope=local','POST',undefined,token);
try{
 const first=await login();
 const opening=await req(rest,'/rpc/lt21_open_portal','POST',{},first.access_token);
 assert.equal(opening.user_id,f.account);
 await logout(first.access_token);
 const second=await login();
 const profile=await req(auth,'/user','GET',undefined,second.access_token);
 const factor=profile.factors.find(x=>x.factor_type==='totp'&&x.status==='verified');
 assert.ok(factor);
 const challenge=await req(auth,'/factors/'+factor.id+'/challenge','POST',{},second.access_token);
 const verified=await req(auth,'/factors/'+factor.id+'/verify','POST',{challenge_id:challenge.id,code:testTotp(f.totpSecret)},second.access_token);
 assert.deepEqual(await req(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[]);
 await req(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:opening.event_id},verified.access_token);
 if(process.env.LEGALTECH_QA_MISSING_OBJECTS_DRILL==='1'){
  try {
   const rows=await req(rest,'/lt6_documents?select=id,sha256,object_path&id=eq.'+f.doc,'GET',undefined,verified.access_token);
   assert.deepEqual(rows,[{id:f.doc,sha256:f.expected,object_path:f.path}]);
   const res=await fetch(storage+'/object/authenticated/777-legaltech-v06/'+f.path,{
    headers:{Authorization:'Bearer '+verified.access_token},redirect:'error',signal:AbortSignal.timeout(15000)
   });
   const failure=await res.json();
   const code=String(failure.statusCode??failure.code??'');
   if(res.status===500){
    // Official local Storage can emit a generic 500 for a missing backend file.
    // The test harness—not the HTTP status—establishes the omitted copy.
    assert.equal(code,'500');
   } else {
    assert.ok([400,404].includes(res.status),'Respuesta inesperada del almacenamiento incompleto.');
    assert.match(String(failure.error??failure.code??failure.message),/not.?found|nosuchkey/i);
   }
   console.log('Respuesta del almacenamiento incompleto: HTTP '+res.status+'.');
   console.log('Ensayo de fallo local: el registro restaurado existe pero el archivo falta. Resultado: no reabrir.');
  } finally { await logout(verified.access_token); }
  process.exit(0);
 }
 const browserUsed=process.env.LEGALTECH_NATIVE_BROWSER==='1';
 const browserCreated=browserUsed && JSON.parse(await readFile(join(dirname(process.env.QA_FIXTURE),'browser-created.json'),'utf8'));
 const accessible=(await req(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token)).map(row=>row.id).sort();
 assert.deepEqual(accessible,(browserUsed?[f.cid,f.secondImportedCase,f.incompleteCase,browserCreated.caseId]:[f.cid,f.secondImportedCase,f.incompleteCase]).sort());
 const docketMatches=await req(rest,'/lt11_case_registry?select=case_id&dockets=cs.'+encodeURIComponent('{'+f.docket+'}'),'GET',undefined,verified.access_token);
 assert.deepEqual(docketMatches.map(x=>x.case_id).sort(),[f.cid,f.secondImportedCase].sort());
 console.log('Restauración real local: la búsqueda por radicado conserva dos coincidencias internas, sin devolver el caso de otra firma.');
 if(browserUsed){
  const visible=await req(rest,'/lt6_cases?select=id,client_id,title,specialty,owner_id&id=eq.'+browserCreated.caseId,'GET',undefined,verified.access_token);
  assert.deepEqual(visible,[{id:browserCreated.caseId,client_id:browserCreated.clientId,title:browserCreated.caseTitle,
     specialty:'administrativo',owner_id:f.account}]);
  const clients=await req(rest,'/lt6_clients?select=id,display_name,privacy_basis&id=eq.'+browserCreated.clientId,'GET',undefined,verified.access_token);
  assert.deepEqual(clients,[{id:browserCreated.clientId,display_name:browserCreated.clientName,privacy_basis:'pendiente'}]);
  console.log('Restauración real local: cliente y expediente dados de alta en el navegador conservan vinculación, titular y tratamiento pendiente.');
  const titleHistory=await req(rest,'/rpc/lt52_case_title','POST',{p_action:'history',p_case:browserCreated.caseId},verified.access_token);
  assert.equal(titleHistory.title,browserCreated.caseTitle);
  assert.equal(titleHistory.revision,1);
  assert.deepEqual(titleHistory.entries.map(x=>[x.previous_title,x.new_title,x.reason,x.actor_id]),[
   [browserCreated.originalCaseTitle,browserCreated.caseTitle,browserCreated.titleReason,f.account]
  ]);
  console.log('Restauración real local: asunto anterior, nuevo y constancia conservados sin modificar la identidad del expediente.');

  const incomplete=await req(rest,'/rpc/lt37_quality','POST',{p_action:'detail',p_data:{case_id:f.incompleteCase}},verified.access_token);
  assert.equal(incomplete.case.docket_raw,'99999-000');
  assert.deepEqual(incomplete.case.dockets,[]);
  assert.ok(incomplete.case.issues.includes('sin_radicado'));
  assert.equal(incomplete.reviews[0].note,'Consultar la fuente: el radicado está incompleto');
  console.log('Restauración real local: el radicado incompleto y su constancia reaparecen sin alterar el informe.');
  const profile=await req(rest,'/rpc/lt39_case_profile','POST',{p_action:'get',p_data:{case_id:f.cid}},verified.access_token);
  assert.deepEqual(profile.versions.map(v=>[v.revision,v.profile.parties[0].name,v.profile.amount,v.locator]),[
   [2,'Parte ficticia rectificada QA','1250.75','Acta ficticia posterior, página 3'],
   [1,'Parte ficticia original QA','1234.50','Hoja ficticia, fila 2'],
  ]);
  const source=await req(rest,'/lt11_source_rows?select=original_cells&case_id=eq.'+f.cid,'GET',undefined,verified.access_token);
  assert.deepEqual(source,[{original_cells:{origen:'Nombre sin modificar del informe QA'}}]);
  console.log('Restauración real local: dos versiones de la ficha y fila original separada e inalterada.');
  const [relevo]=await req(rest,'/rpc/lt14_list_tasks','POST',{p_case:f.cid,p_query:'Cotejar notificación de secretaría en relevo QA'},verified.access_token);
  assert.equal(relevo.status,'completada');
  const handoff=await req(rest,'/lt14_task_versions?select=revision,created_by&task_id=eq.'+relevo.task_id+'&order=revision.asc','GET',undefined,verified.access_token);
  assert.deepEqual(handoff,[{revision:1,created_by:f.account},{revision:2,created_by:f.assistant.id}]);
  const removed=await req(rest,'/lt6_members?select=user_id&case_id=eq.'+f.cid+'&user_id=eq.'+f.assistant.id,'GET',undefined,verified.access_token);
  assert.deepEqual(removed,[]);
  console.log('Restauración real local: el historial del relevo conserva autores sin restaurar el acceso retirado.');
  const classification=await req(rest,'/rpc/lt43_document_classification','POST',{p_action:'get',p_data:{document_id:f.imported.id}},verified.access_token);
  assert.deepEqual(classification.versions.map(v=>[v.revision,v.before_kind,v.document_kind,v.expected_sha256,v.actor_name]),[
   [2,'auto','notificacion',f.imported.sha,'Abogado QA'],[1,'candidato','auto',f.imported.sha,'Abogado QA'],
  ]);
  const classifiedFile=await req(storage,'/object/authenticated/777-legaltech-sentencias/'+f.imported.path,'GET',undefined,verified.access_token);
  assert.equal(createHash('sha256').update(classifiedFile).digest('hex'),f.imported.sha);
  const [reviewState]=await req(rest,'/lt11_judgments?select=review_status&id=eq.'+f.imported.id,'GET',undefined,verified.access_token);
  assert.equal(reviewState.review_status,'pendiente_revision');
  console.log('Restauración real local: clasificación versionada conserva el PDF original y no acredita un cotejo jurídico.');
  const changes=await req(rest,'/rpc/lt36_team_access','POST',{p_action:'history'},verified.access_token);
  assert.deepEqual(changes.map(x=>[x.active,x.actor_email,x.target_email,x.note]),[
   [true,f.email,f.staff.email,'Reactivación de cuenta ficticia para auditoría'],
   [false,f.email,f.staff.email,'Suspensión de cuenta ficticia para auditoría'],
  ]);
  assert.ok(changes.every(x=>Number.isFinite(Date.parse(x.occurred_at))));
  console.log('Restauración real local: bitácora conserva estado, responsable, cuenta afectada, hora y motivo.');

 }
 const hearings=await req(rest,'/lt46_hearing_versions?hearing_id=eq.'+f.hearing.id+'&order=revision.asc','GET',undefined,verified.access_token);
 assert.deepEqual(hearings.map(x=>[x.id,x.created_by,x.starts_at,x.status]),f.hearing.history);
 assert.ok(hearings.every(x=>x.citation_id===f.hearing.citation));
 const [event]=await req(rest,'/lt7_events?select=id,evidence:lt6_documents(id,object_path,sha256)&id=eq.'+f.eventId,'GET',undefined,verified.access_token);
 assert.equal(event.evidence.id,f.hearing.citation);
 assert.equal(event.evidence.sha256,f.expected);
 const evidenceBytes=await req(storage,'/object/authenticated/777-legaltech-v06/'+event.evidence.object_path,'GET',undefined,verified.access_token);
 assert.equal(createHash('sha256').update(evidenceBytes).digest('hex'),f.expected);
 console.log('Restauración real local: cronología conserva el enlace privado al soporte y su SHA-256.');
 const [deadline]=await req(rest,'/lt6_deadlines?select=notification_id,accountable_lawyer_id,trigger_on,completed_by&id=eq.'+f.deadline,'GET',undefined,verified.access_token);
 assert.deepEqual(deadline,{notification_id:f.eventId,accountable_lawyer_id:f.account,trigger_on:'2030-02-06',completed_by:f.account});
 console.log('Restauración real local: propuesta conserva la notificación, fecha base, responsable y constancia de quien cerró.');
 const [revised]=await req(rest,'/lt6_deadlines?select=date_revision,notification_id,trigger_on,due_on,reviewed_by,completed_by&id=eq.'+f.revisable,'GET',undefined,verified.access_token);
 assert.deepEqual(revised,{date_revision:1,notification_id:f.eventId,trigger_on:'2030-02-07',due_on:'2030-02-11',reviewed_by:f.account,completed_by:f.account});
 const history=await req(rest,'/rpc/lt50_manual_deadline','POST',{p_action:'history',p_id:f.revisable},verified.access_token);
 assert.equal(history.revision,1);
 assert.equal(history.entries.length,1);
 assert.equal(history.entries[0].previous_reviewed_by,f.account);
 assert.equal(history.entries[0].previous_trigger_on,'2030-02-06');
 console.log('Restauración real local: versión vigente y revisión anterior conservadas con la notificación original.');

 const rows=await req(rest,'/lt6_documents?select=id,sha256,object_path&id=eq.'+f.doc,'GET',undefined,verified.access_token);
 assert.deepEqual(rows,[{id:f.doc,sha256:f.expected,object_path:f.path}]);
 const bytes=await req(storage,'/object/authenticated/777-legaltech-v06/'+f.path,'GET',undefined,verified.access_token);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),f.expected);
 await logout(verified.access_token);
 console.log('Restauración real local: MFA, permisos de las dos capas, metadatos y PDF conservados tras recuperar base y objetos en puertos distintos.');
}catch(e){console.error('Restauración de prueba: '+String(e.message??e).split('\n')[0]);process.exitCode=1}
