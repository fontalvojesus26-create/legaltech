import {mountReviewQueue}from '/review-queue-ui.js';
import {mountOperations}from '/operations-ui.js';
import {mountProcessQuality}from '/quality-ui.js';
import {mountTeamAccess}from '/team-access-ui.js';
import {mountOfficeWorkspace}from '/office-ui.js';
import {mountTimeTracking}from '/times-ui.js';
import {mountAlertCenter}from '/alerts-ui.js';
import {mountTermCalculator}from '/term-ui.js';
import {mountClientLinks}from '/links-ui.js';
import {mountDocumentFlow} from '/document-ui.js';
import {mountMarketing} from '/marketing-ui.js';
import {mountCaseAssistant} from '/assistant-ui.js';
import {mountWritingWorkshop}from '/writing-ui.js';
import {mountAccessReport}from '/access-ui.js';
import {mountCaseChat}from '/chat-ui.js';
import {mountWorkspaceShell}from '/shell-ui.js';
import {mountClientAccounts}from '/accounts-ui.js';
import {requirePortalAccess}from '/portal-access.mjs';
import {canOpenWorkspaceView} from '/workspace-access.mjs';
import {mountAgenda,mountHearings} from '/agenda-ui.js';
import {mountTasks} from '/task-ui.js';
import {mountImportedProcesses} from '/import-ui.js';
import {mountLegalLibrary} from '/legal-ui.js';
import { createRemoteClient } from '/remote-client.mjs';
import {todayBogota} from '/deadline-board.mjs';
const $=id=>document.getElementById(id);
const state={client:null,staff:null,access:null,cases:[],clients:[],staffList:[]};
let noticeTimer;const notice=(txt,error=false)=>{const node=$('notice');clearTimeout(noticeTimer);node.className=error?'error':'success';node.textContent=txt;if(!error)noticeTimer=setTimeout(()=>{node.textContent='';node.className='';},8000);};
const reviewQueue=mountReviewQueue({getContext:()=>state,notice,onOpenCase:(caseId,documentId)=>{openView('import',true);imported.openCase(caseId,documentId);}});
const operations=mountOperations({getContext:()=>state,notice,onOpenCase:caseId=>{openView('quality',true);quality.openCase(caseId);},onOpenArchive:caseId=>{openView('import',true);imported.openCase(caseId);}});
const quality=mountProcessQuality({getContext:()=>state,notice,onOpenArchive:caseId=>{openView('import',true);imported.openCase(caseId);}});
const teamAccess=mountTeamAccess({getContext:()=>state,notice});
const officeWorkspace=mountOfficeWorkspace({getContext:()=>state,notice});
const timeTracking=mountTimeTracking({getContext:()=>state,notice});
const documentFlow=mountDocumentFlow({getContext:()=>state,notice});
const marketing=mountMarketing({getContext:()=>state,notice});
const writer=mountWritingWorkshop({getContext:()=>state,notice});
const accessReport=mountAccessReport({getContext:()=>state,notice});
const chat=mountCaseChat({getContext:()=>state,notice});
const termCalculator=mountTermCalculator({getContext:()=>state,notice,onApproved:async id=>{$('deadline-case').value=id;await Promise.all([renderDeadlines(),renderGlobalDeadlineBoard()]);agenda.open();}});
const alertCenter=mountAlertCenter({getContext:()=>state,notice,onOpen:async target=>{if(!state.cases.some(c=>c.id===target.caseId))await refresh();if(!state.cases.some(c=>c.id===target.caseId))throw Error('El expediente ya no está disponible para tu cuenta.');if(target.watchId){notice('Este aviso pertenece al piloto judicial retirado. Consulta el expediente y la fuente oficial.',true);return;}else if(target.proposalId){openView('terms',true);termCalculator.openProposal(target.proposalId);}else if(target.taskId){openView('tasks',true);tasks.openTask(target.taskId);}else{openView('terms');$('deadline-case').value=target.caseId;await renderDeadlines();$('deadline-list').scrollIntoView({behavior:'smooth',block:'start'});}}});
const links=mountClientLinks({getContext:()=>state,notice});
const accounts=mountClientAccounts({getContext:()=>state,notice});
const assistant=mountCaseAssistant({getContext:()=>state,notice,
 onUseSource:args=>{if(writer.fromSource(args))openView('writing',true);},
 onOpenArchive:id=>{if(documentFlow.openCase(id))openView('document-flow',true);},
 onOpenTasks:id=>{openView('tasks',true);tasks.openTask(id);},
 onOpenEvents:id=>{openView('events');$('event-case').value=id;safe(renderEvents);},
 onOpenTerms:id=>{openView('terms');$('deadline-case').value=id;safe(renderDeadlines);}});
const hearings=mountHearings({getContext:()=>state,notice});
const agenda=mountAgenda({getContext:()=>state,notice,onOpenTask:id=>{openView('tasks',true);tasks.openTask(id);},onOpenDeadline:id=>{openView('terms');$('deadline-case').value=id;safe(renderDeadlines);}});
const tasks=mountTasks({getContext:()=>state,notice});
const imported=mountImportedProcesses({getContext:()=>state,notice});
const library=mountLegalLibrary({getContext:()=>state,notice});
const shell=mountWorkspaceShell({getContext:()=>state,onOpen:view=>openView(view),onOpenCase:id=>{if(documentFlow.openCase(id))openView('document-flow',true);},notice});
function el(tag,text,cls=''){const e=document.createElement(tag);e.textContent=String(text??'');if(cls)e.className=cls;return e;}
function option(id,text){const o=document.createElement('option');o.value=id;o.textContent=text;return o;}
function formValue(id){return $(id).value.trim();}
async function config(){const r=await fetch('/api/lt6-public-config',{cache:'no-store'});if(!r.ok)throw Error('El portal está bloqueado: falta autorización/configuración verificada del proyecto.');return r.json();}
function caseTitlePanel(caseId){
 const panel=el('details','','detail'),content=el('div','','list');
 panel.append(el('summary','Gestionar asunto'),content);
 let load=0;
 panel.addEventListener('toggle',()=>{const epoch=++load;if(!panel.open)return;
  const client=state.client;content.replaceChildren(el('p','Cargando asunto…','small muted'));
  safe(async()=>{
   try{
    const data=await client.caseTitle({action:'history',caseId});
    if(epoch!==load||!panel.isConnected||state.client!==client)return;
    content.replaceChildren(el('p','Asunto vigente: '+data.title,'small'));
    if(!data.editable)content.append(el('p',data.imported?'Este expediente es importado. Revisa su fuente en el módulo de calidad.':'El asunto se puede corregir solo en expedientes activos.','small muted'));
    else{
     const form=el('form','','detail'),title=el('input'),reason=el('textarea'),submit=el('button','Guardar asunto');
     title.required=true;title.minLength=2;title.maxLength=250;title.value=data.title;
     reason.required=true;reason.minLength=10;reason.maxLength=500;submit.type='submit';
     const titleLabel=el('label','Nuevo asunto'),reasonLabel=el('label','Motivo del cambio');
     titleLabel.append(title);reasonLabel.append(reason);
     form.append(titleLabel,reasonLabel,el('p','Se conserva el asunto anterior. El cambio no altera el radicado, el cliente ni la especialidad.','small muted'),submit);
     let attempt=null;
     form.addEventListener('submit',event=>{event.preventDefault();if(submit.disabled)return;submit.disabled=true;
      safe(async()=>{try{
       const args={action:'save',caseId,revision:data.revision,expectedTitle:data.title,title:title.value.trim(),reason:reason.value.trim()};
       const signature=JSON.stringify(args);
       if(attempt?.signature!==signature)attempt={signature,id:crypto.randomUUID()};
       await client.caseTitle({...args,request:attempt.id});if(state.client!==client)return;
       await refresh();notice('Asunto corregido con constancia e historial.');
      }finally{submit.disabled=false;}});
     });
     content.append(form);
    }
    if(data.revision>data.entries.length)content.append(el('p','Se muestran las 50 correcciones más recientes.','small muted'));
    for(const h of data.entries)content.append(el('p',`Versión ${h.revision} · ${h.previous_title} → ${h.new_title}. Motivo: ${h.reason}`,'small'));
   }catch(e){if(epoch===load&&panel.isConnected)content.replaceChildren(el('p',e.message,'small error'));}
  });
 });
 return panel;
}
async function refresh(){
 const [clients,cases]=await Promise.all([state.client.listClients(),state.client.listCases()]);
 state.clients=clients;state.cases=cases;library.refreshCases();
 shell.recent();
 $('count-clients').textContent=clients.length;$('count-cases').textContent=cases.length;
 $('case-list').replaceChildren();
 for(const c of cases){const item=el('div',`${c.title} · ${c.specialty} · ${c.status}`,'item');item.append(el('div',c.id,'small muted'));if(state.staff.role==='abogado'&&c.owner_id===state.staff.user_id)item.append(caseTitlePanel(c.id));$('case-list').append(item);}
 if(!cases.length)$('case-list').append(el('p','No hay expedientes asignados.','muted'));
 for(const id of ['case-client','deadline-case','document-case','event-case','member-case'])$(id).replaceChildren();
 clients.forEach(c=>$('case-client').append(option(c.id,c.display_name)));
 cases.forEach(c=>{ for(const id of ['deadline-case','document-case','event-case','member-case'])$(id).append(option(c.id,c.title)); });
 await Promise.all([renderDeadlines(),renderDocuments(),renderEvents(),renderMembers(),renderGlobalDeadlineBoard()]);
}
let boardRequest=0;
async function renderGlobalDeadlineBoard(){
 const request=++boardRequest,client=state.client;
 const today=todayBogota(), scope={from:today,to:today,mine:false,kind:'termino'};
 const [summary,rows]=await Promise.all([client.getAgendaSummary(scope),client.listAgenda({...scope,scope:'alerts'})]);
 if(request!==boardRequest||state.client!==client)return;
 const nextWeek=new Date(Date.parse(summary.today+'T00:00:00Z')+7*86400000).toISOString().slice(0,10);
 const target=$('global-deadlines');target.replaceChildren();
 $('count-overdue').textContent=summary.overdue;
 $('count-soon').textContent=summary.soon;
 $('count-unreviewed').textContent=summary.unreviewed;
 for(const d of rows.slice(0,15)){
  const related=state.cases.find(c=>c.id===d.case_id);
  const label=d.due_on<summary.today?'FECHA VENCIDA':d.due_on===summary.today?'Hoy':d.due_on<nextWeek?'Próximo':'Posterior';
  const item=el('div',`${label} · ${d.due_on} · ${d.title}`,'item');
  item.append(el('div',`${related?.title||'Expediente asignado'} · ${d.unreviewed?'SIN REVISIÓN JURÍDICA':'Revisión registrada'}`,'small muted'));
  target.append(item);
 }
 if(rows.length>15)target.append(el('p','Se muestran 15 avisos. Consulta la agenda para ver todos.','muted'));
 if(!rows.length)target.append(el('p','No hay avisos de términos visibles.','muted'));
}
const refreshDeadlineViews=()=>Promise.all([renderDeadlines(),renderGlobalDeadlineBoard()]);
function deadlineRevisionPanel(d,canRectify){
 const panel=el('details','','detail'),history=el('div','','list');
 panel.append(el('summary','Historial de fechas'),history);
 panel.addEventListener('toggle',()=>{if(!panel.open)return;safe(async()=>{
  const data=await state.client.manualDeadline({action:'history',id:d.id});
  if(!panel.isConnected)return;
  history.replaceChildren();
  if(!data.entries.length)history.append(el('p','Sin rectificaciones registradas.','small muted'));
  else if(data.revision>data.entries.length)history.append(el('p','Se muestran las 50 rectificaciones más recientes.','small muted'));
  for(const h of data.entries){
   const entry=el('div','','item');
   entry.append(el('p',`Rectificación ${h.revision} · ${new Date(h.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}`),
    el('p',`Fecha base: ${h.previous_trigger_on} → ${h.new_trigger_on} · Vencimiento: ${h.previous_due_on} → ${h.new_due_on}`,'small'),
    el('p',h.previous_reviewed_at?'La revisión anterior quedó sin efecto.':'No había revisión anterior.','small'),
    el('p',h.reason,'small'));
   history.append(entry);
  }
 });});
 if(canRectify){
  const form=el('form','','detail');
  const field=(title,input)=>{const label=el('label',title);label.append(input);form.append(label);return input;};
  const trigger=field('Nueva fecha base',el('input'));trigger.type='date';trigger.value=d.trigger_on;trigger.required=true;
  const due=field('Nuevo vencimiento propuesto',el('input'));due.type='date';due.value=d.due_on;due.required=true;
  const why=field('Motivo de la rectificación',el('textarea'));why.minLength=15;why.maxLength=500;why.required=true;
  const submit=el('button','Guardar rectificación');submit.type='submit';
  form.prepend(el('p','Este cambio conserva las fechas anteriores y deja el término pendiente de revisión.','small muted'));
  form.append(submit);panel.append(form);
  let attempt=null;
  form.addEventListener('submit',event=>{event.preventDefault();if(submit.disabled)return;
   submit.disabled=true;safe(async()=>{try{
    const data={action:'rectify',id:d.id,revision:d.date_revision,triggerOn:trigger.value,dueOn:due.value,reason:why.value.trim()};
    const signature=JSON.stringify(data);
    if(attempt?.signature!==signature)attempt={signature,id:crypto.randomUUID()};
    await state.client.manualDeadline({...data,request:attempt.id});
    await refreshDeadlineViews();notice('Rectificación registrada. Falta revisar las fechas vigentes.');
   }finally{submit.disabled=false;}});
  });
 }
 return panel;
}
let deadlineRequest=0;
async function renderDeadlines(){
 const request=++deadlineRequest, id=formValue('deadline-case'), select=$('deadline-notification');
 const selected=select.value;
 $('deadline-list').replaceChildren();select.replaceChildren(option('','Sin notificación enlazada'));
 select.disabled=true;$('deadline-origin').required=false;
 if(!id)return;
 const [deadlines,events]=await Promise.all([state.client.listDeadlines(id),state.client.listEvents(id)]);
 if(request!==deadlineRequest)return;
 for(const e of events)if(e.kind==='notificacion'&&e.classification==='administrativo'&&e.evidence){
  select.append(option(e.id,`${e.event_on} · ${e.summary}`));
 }
 if([...select.options].some(x=>x.value===selected))select.value=selected;
 select.disabled=false;$('deadline-origin').required=!!select.value;
 for(const d of deadlines){const item=el('div',`${d.due_on} — ${d.title}`,'item');item.append(el('p',d.rule_reference,'small muted'));
  if(d.trigger_on)item.append(el('p',`Fecha base propuesta: ${d.trigger_on}`,'small'));
  if(d.notification)item.append(el('p',`Notificación: ${d.notification.event_on} · ${d.notification.summary} · Soporte: ${d.notification.evidence?.title||'no disponible'}`,'small'));
  if(d.notification?.evidence)item.append(supportDownload(d.notification.evidence));
  if(d.accountable_lawyer_id)item.append(el('p',`Responsable: ${d.accountable?.display_name||'abogado titular registrado'}`,'small'));
  item.append(el('p',d.completed_at?'Cumplido':d.reviewed_at?'Revisado por abogado':'Pendiente de revisión','small'));
  if(d.completed_at&&d.completion_note)item.append(el('p',d.completion_note,'small muted'));
  const linked=!!d.notification_id&&Number.isSafeInteger(d.date_revision);
  const owner=state.staff.role==='abogado'&&state.cases.some(c=>c.id===id&&c.owner_id===state.staff.user_id);
  if(d.reviewed_at&&!d.completed_at && state.staff.role==='abogado'&&(!linked||owner)){const note=el('input');note.placeholder='Constancia de cumplimiento (mínimo 5 caracteres)';const b=el('button','Cerrar término');b.addEventListener('click',()=>safe(async()=>{if(linked)await state.client.manualDeadline({action:'close',id:d.id,revision:d.date_revision,reason:note.value});else await state.client.closeDeadline({id:d.id,note:note.value});await Promise.all([renderDeadlines(),renderGlobalDeadlineBoard()]);}));item.append(note,b);}
  if(!d.reviewed_at&&state.staff.role==='abogado'&&(!linked||owner)){const b=el('button','Registrar revisión');b.addEventListener('click',async()=>safe(async()=>{if(linked)await state.client.manualDeadline({action:'review',id:d.id,revision:d.date_revision});else await state.client.reviewDeadline(d.id);await refreshDeadlineViews();}));item.append(b);}
  if(linked)item.append(deadlineRevisionPanel(d,owner&&!d.completed_at));
  $('deadline-list').append(item);
 }
}
async function renderDocuments(){
 const id=formValue('document-case');$('document-list').replaceChildren();if(!id)return;
 for(const d of await state.client.listDocuments(id)){
  const item=el('div',`${d.title} · ${d.classification}`,'item');
  const b=el('button','Descargar');b.className='secondary';b.addEventListener('click',()=>safe(async()=>{
    const result=await state.client.downloadDocument(d);const url=URL.createObjectURL(result.blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=d.object_path.split('/').pop();anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Integridad SHA-256 verificada antes de descargar.');
  }));item.append(b);$('document-list').append(item);
 }
}
async function safe(work){try{await work();}catch(e){notice(e.message,true);}}
let evidenceRequest=0, eventRequest=0;
async function renderEventOptions(){
 const request=++evidenceRequest, id=formValue('event-case'), classification=formValue('event-class'), select=$('event-evidence');
 select.replaceChildren(option('','Sin soporte enlazado'));select.disabled=true;
 if(!id)return;
 const docs=await state.client.listDocuments(id);
 if(request!==evidenceRequest)return;
 for(const d of docs)if(d.classification===classification)select.append(option(d.id,d.title));
 select.disabled=false;
}
async function renderEvents(){
 const request=++eventRequest, id=formValue('event-case');$('event-list').replaceChildren();
 const options=renderEventOptions();
 if(!id){await options;return;}
 const [events]=await Promise.all([state.client.listEvents(id),options]);
 if(request!==eventRequest)return;
 for(const e of events){
  const item=el('div',`${e.event_on} · ${e.kind} · ${e.summary}`,'item');item.append(el('div',`${e.classification} · ${e.id}`,'small muted'));
  if(e.evidence)item.append(el('div',e.evidence.title,'small'),supportDownload(e.evidence));
  $('event-list').append(item);
 }
 if(!events.length)$('event-list').append(el('p','Sin actuaciones visibles','muted'));
}
function supportDownload(d){
 const b=el('button','Descargar soporte');b.className='secondary';
 b.addEventListener('click',()=>safe(async()=>{
  const result=await state.client.downloadDocument(d);const url=URL.createObjectURL(result.blob);
  const anchor=document.createElement('a');anchor.href=url;anchor.download=d.object_path.split('/').pop();anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Integridad SHA-256 verificada antes de descargar.');
 }));
 return b;
}
async function renderMembers(){
 $('member-list').replaceChildren();if(state.staff?.role!=='abogado')return;
 const id=formValue('member-case');if(!id)return;
 for(const m of await state.client.listMembers(id)){
  const user=state.staffList.find(s=>s.user_id===m.user_id);
  const item=el('div',`${user?.display_name||m.user_id} · ${user?.role||'Usuario'}${m.reserved_access?' · reserva autorizada':''}`,'item');
  if(user?.user_id!==state.staff.user_id){const b=el('button','Retirar acceso');b.className='secondary';b.addEventListener('click',()=>safe(async()=>{await state.client.removeMember({caseId:id,userId:m.user_id});await renderMembers();notice('Se retiró acceso del expediente.');}));item.append(b);} $('member-list').append(item);
 }
}
async function enterWorkspace(staff){
 state.access=staff.role==='cliente'?{is_admin:false,marketing:false}:await state.client.getAccessProfile();
 if(staff.role==='marketing'&&!state.access.marketing)throw Error('Esta cuenta no tiene asignado el acceso privado de Marketing.');
 state.staff=staff;
 $('mfa').hidden=true;$('mfa-qr').hidden=true;$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';$('mfa-secret').hidden=true;$('mfa-code').value='';
 $('workspace').hidden=false;$('case-create').hidden=staff.role!=='abogado';
 $('membership-section').hidden=true;
 for(const button of document.querySelectorAll('[data-open]'))button.hidden=!canOpenWorkspaceView(staff,state.access,button.dataset.open);
 $('workspace-metrics').hidden=['marketing','cliente'].includes(staff.role);
 shell.enter();
 if(staff.role==='marketing'){openView('marketing');notice('Marketing privado: acceso exclusivo de Marketing y administrador.');return;}
 if(staff.role==='cliente'){openView('chat');notice('Acceso del cliente: solo conversaciones compartidas y sus adjuntos.');return;}
 openView('overview');
 state.staffList=await state.client.listStaff();
 $('client-lawyer').replaceChildren(option('','Sin asignar'));
 for(const s of state.staffList.filter(s=>s.role==='abogado'))$('client-lawyer').append(option(s.user_id,s.display_name));
 $('member-user').replaceChildren();
 for(const s of state.staffList.filter(s=>s.role!=='marketing'))$('member-user').append(option(s.user_id,`${s.display_name} · ${s.role}`));
 await refresh();agenda.start();alertCenter.start();timeTracking.start();notice('Acceso verificado. Tu espacio de trabajo está listo.');
}
$('login-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{
 const settings=await config();
 if(settings.portalGateRequired){const p=requirePortalAccess();if(p.email.toLowerCase()!==formValue('email').toLowerCase())throw Error('Usa la misma cuenta con la que abriste el portal.');}
 const client=createRemoteClient(settings);
 const flow=await client.signIn(formValue('email'),$('password').value);state.client=client;
 $('password').value='';$('login').hidden=true;$('mfa').hidden=false;
 if(flow.stage==='enroll'){if(flow.qrCode){const raw=flow.qrCode;const img=$('mfa-qr');if(raw.startsWith('data:image/'))img.src=raw;else img.src=URL.createObjectURL(new Blob([raw],{type:'image/svg+xml'}));img.hidden=false;}$('mfa-instructions').textContent='Configure un autenticador TOTP e introduzca el código.';$('mfa-secret').textContent=flow.secret||flow.uri;$('mfa-secret').hidden=false;}
 else {$('mfa-instructions').textContent='Introduzca el código de su autenticador ya registrado.';$('mfa-secret').hidden=true;}
 notice('Contraseña comprobada. Falta completar segundo factor.');
});});
$('mfa-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{const staff=await state.client.verifyMfa(formValue('mfa-code'));await enterWorkspace(staff);});});
$('mfa-cancel').addEventListener('click',()=>safe(async()=>{await state.client?.signOut();state.client=null;state.staff=null;$('mfa').hidden=true;$('mfa-qr').hidden=true;$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';$('login').hidden=false;notice('Inicio de sesión cancelado.');}));
$('logout').addEventListener('click',()=>safe(async()=>{chat.reset();alertCenter.reset();timeTracking.reset();officeWorkspace.reset();teamAccess.reset();quality.reset();operations.reset();reviewQueue.reset();termCalculator.reset();accounts.reset();links.reset();shell.reset();await state.client?.signOut();state.client=null;state.staff=null;state.access=null;state.cases=[];state.clients=[];state.staffList=[];accessReport.reset();marketing.reset();assistant.reset();writer.reset();library.reset();imported.reset();tasks.reset();agenda.reset();hearings.reset();documentFlow.reset();$('workspace').hidden=true;location.reload();}));
$('portal-lock').addEventListener('click',()=>safe(async()=>{chat.reset();alertCenter.reset();timeTracking.reset();officeWorkspace.reset();teamAccess.reset();quality.reset();operations.reset();reviewQueue.reset();termCalculator.reset();accounts.reset();links.reset();shell.reset();accessReport.reset();await state.client?.signOut();location.reload();}));
$('workspace-refresh').addEventListener('click',()=>safe(async()=>{if(!['abogado','auxiliar','secretaria'].includes(state.staff?.role))return;const button=$('workspace-refresh');button.disabled=true;try{await refresh();notice('Datos actualizados desde Supabase.');}finally{button.disabled=false;}}));
$('client-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.addClient({firmId:state.staff.firm_id,name:formValue('client-name'),intakeLawyerId:formValue('client-lawyer')||null});$('client-name').value='';await refresh();notice('Cliente creado; tratamiento de datos pendiente.');});});
$('case-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.addCase({firmId:state.staff.firm_id,clientId:formValue('case-client'),title:formValue('case-title'),specialty:formValue('case-specialty')});$('case-title').value='';await refresh();notice('Expediente creado con acceso restringido.');});});
$('deadline-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.addDeadline({firmId:state.staff.firm_id,caseId:formValue('deadline-case'),title:formValue('deadline-title'),dueOn:formValue('deadline-due'),ruleReference:formValue('deadline-rule'),triggerOn:formValue('deadline-origin')||null,notificationId:formValue('deadline-notification')||null});$('deadline-notification').value='';$('deadline-origin').value='';await Promise.all([renderDeadlines(),renderGlobalDeadlineBoard()]);notice('Término registrado SIN validación jurídica.');});});
$('deadline-case').addEventListener('change',()=>{$('deadline-origin').value='';safe(renderDeadlines);});
$('deadline-notification').addEventListener('change',()=>{$('deadline-origin').required=!!formValue('deadline-notification');});$('document-case').addEventListener('change',()=>safe(renderDocuments));
$('event-case').addEventListener('change',()=>safe(renderEvents));$('event-class').addEventListener('change',()=>safe(renderEventOptions));$('member-case').addEventListener('change',()=>safe(renderMembers));
$('event-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.addEvent({firmId:state.staff.firm_id,caseId:formValue('event-case'),eventOn:formValue('event-date'),kind:formValue('event-kind'),summary:formValue('event-summary'),classification:formValue('event-class'),evidenceId:formValue('event-evidence')||null});$('event-summary').value='';await renderEvents();notice('Actuación registrada, sujeta a revisión jurídica.');});});
$('member-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.addMember({firmId:state.staff.firm_id,caseId:formValue('member-case'),userId:formValue('member-user'),reservedAccess:$('member-reserved').checked});await renderMembers();notice('Asignación registrada y sometida a RLS.');});});
$('document-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await state.client.uploadDocument({firmId:state.staff.firm_id,caseId:formValue('document-case'),title:formValue('document-title'),classification:formValue('document-class'),file:$('document-file').files[0]});await renderDocuments();notice('Documento cargado al bucket privado.');});});
config().then(async c=>{const r=await fetch(c.url+'/auth/v1/settings',{headers:{apikey:c.publishableKey}});if(!r.ok)throw Error('No se pudo comprobar Supabase. Intente de nuevo.');notice('Tu acceso está disponible. Ingresa para continuar.');}).catch(e=>notice(e.message,true));

function openView(view,skipLoad=false){
 if(!canOpenWorkspaceView(state.staff,state.access,view)){notice('No tienes acceso a esta sección.',true);return;}
 shell.view(view);
 if(view!=='alerts')alertCenter.close();
 if(view==='alerts')alertCenter.open();
 if(view==='times')timeTracking.open();
 if(view==='office')officeWorkspace.open();
 if(!skipLoad&&view==='terms')termCalculator.open();
 if(view!=='accounts'){accounts.close();links.close();}
 if(view==='accounts'){accounts.open();links.open();}
 if(view==='marketing')marketing.open();
 if(view==='chat')chat.open();
 if(view==='access')accessReport.open();
 if(!skipLoad&&view==='quality')quality.open();
 if(view==='operations')operations.open();
 if(view==='review-queue')reviewQueue.open();
 if(view==='team-access')teamAccess.open();
 if(view==='assistant')assistant.open();
 if(!skipLoad&&view==='writing')writer.open();
 if(!skipLoad&&view==='document-flow'&&state.staff)documentFlow.open();
 if(view==='agenda'&&state.staff){agenda.open();hearings.open();}
 if(!skipLoad&&view==='tasks'&&state.staff)tasks.open();
 if(!skipLoad&&view==='import'&&state.staff)imported.open();
 if(view==='library'&&state.staff)library.open();
 for(const section of document.querySelectorAll('[data-view]'))section.hidden=section.dataset.view!==view||(['membership-section','case-create'].includes(section.id)&&state.staff?.role!=='abogado');
 for(const b of document.querySelectorAll('[data-open]')){b.classList.toggle('active',b.dataset.open===view);b.setAttribute('aria-current',b.dataset.open===view?'page':'false');}
}
for(const b of document.querySelectorAll('[data-open]'))b.addEventListener('click',()=>openView(b.dataset.open));
