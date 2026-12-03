import{mountCaseProfile}from '/case-profile-ui.js';
import{mountCaseFollowup}from '/case-followup-ui.js';
const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const issues={sin_radicado:'Sin radicado completo',sin_juzgado:'Sin juzgado',sin_ciudad:'Sin ciudad',radicado_invalido:'Formato de radicado por revisar',radicado_repetido:'Radicado compartido entre expedientes',sin_fila_origen:'Sin fila de origen vinculada'};
const states={revisar_origen:'Consultar el origen',corregir_datos:'Requiere corrección',datos_contrastados:'Datos contrastados'};
const stamp=t=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(t));
export function mountProcessQuality({getContext,notice,onOpenArchive}){
 let epoch=0,busy=false,after=null,back=[],next=null,selected=null,pending=null,correctionPending=null;
 const allowed=()=>getContext().client?.authenticated&&getContext().access?.is_admin===true;
 const call=(action,data={})=>getContext().client.processQuality(action,data);
 const profile=mountCaseProfile({getContext,notice,run:work,onSaved:async(caseId,check)=>{await summary(check);await list(check);await detail(caseId,check);}});
 const followup=mountCaseFollowup({getContext,notice,run:work,onSaved:async(caseId,check)=>{await summary(check);await list(check);await detail(caseId,check);}});
 function controls(){
  for(const element of $('quality-panel').querySelectorAll('button,input,textarea,select'))element.disabled=busy;
  $('quality-prev').disabled=busy||back.length===0;$('quality-next').disabled=busy||!next;
 }
 async function work(fn){
  if(busy||!allowed())return;
  const generation=epoch,check=()=>generation===epoch&&allowed();busy=true;controls();
  try{await fn(check);}catch(error){if(check())notice(error.message,true);}
  finally{if(generation===epoch){busy=false;controls();}}
 }
 function clearDetail(){selected=null;pending=null;correctionPending=null;profile.reset();followup.reset();$('quality-detail').hidden=true;$('quality-form').reset();$('correction-form').reset();
  for(const id of ['quality-history','quality-source','quality-facts','correction-history'])$(id).replaceChildren();}
 async function summary(check){
  const data=await call('summary');if(!check())return;
  for(const key of ['total','with_issues','sin_radicado','sin_juzgado','sin_ciudad','radicado_invalido','radicado_repetido','sin_fila_origen','with_current_review'])$('quality-'+key).textContent=data[key];
 }
 async function list(check){
  const rows=await call('list',{filter:$('quality-filter').value,query:$('quality-query').value.trim(),after});
  if(!check())return;clearDetail();$('quality-list').replaceChildren();next=rows.length>20?rows[19].case_id:null;
  for(const row of rows.slice(0,20)){
   const item=node('article','','quality-row'),info=node('div');
   info.append(node('h3',row.claimant_label),node('p',row.dockets.length?row.dockets.join(' · '):row.docket_raw||'Sin identificador en el informe','small'),
    node('p',[row.court||'Juzgado pendiente',row.city||'Ciudad pendiente'].join(' · '),'small muted'));
   const tags=node('div','','quality-tags');for(const flag of row.issues)tags.append(node('span',issues[flag],'quality-tag'));
   if(!row.issues.length)tags.append(node('span','Sin alertas de estos controles','quality-tag clear'));
   info.append(tags,node('p',row.reviewed_at?(row.review_current?'Última constancia · ':'Datos cambiaron desde la constancia · ')+states[row.review_state]+' · '+stamp(row.reviewed_at):'Sin constancia de revisión.','small muted'));
   const button=node('button','Revisar expediente','secondary');button.type='button';button.onclick=()=>work(check=>detail(row.case_id,check));
   item.append(info,button);$('quality-list').append(item);
  }
  if(!rows.length)$('quality-list').append(node('p','No hay expedientes que coincidan con estos filtros.','empty-state'));
  $('quality-page').textContent='Página '+(back.length+1);controls();
 }
 async function detail(caseId,check){
  const data=await call('detail',{case_id:caseId});if(!check())return;
  const corrections=await getContext().client.registryCorrection('history',{case_id:caseId});if(!check())return;
  const source=await getContext().client.getCaseSourceRows(caseId);if(!check())return;
  clearDetail();selected={...data,corrections};$('quality-detail').hidden=false;$('quality-title').textContent=data.case.claimant_label;
  $('correction-court').value=data.case.court;$('correction-city').value=data.case.city;
  for(const row of corrections){
   const item=node('article','','item');item.append(node('h3','Corrección '+row.revision),
    node('p',row.actor_name+' · '+stamp(row.created_at),'small muted'),
    node('p','Juzgado anterior · '+(row.before_court||'Sin completar')),node('p','Juzgado guardado · '+(row.after_court||'Sin completar')),
    node('p','Ciudad anterior · '+(row.before_city||'Sin completar')),node('p','Ciudad guardada · '+(row.after_city||'Sin completar')),
    node('p','Fuente · '+row.locator),node('p',row.note));$('correction-history').append(item);
  }
  if(!corrections.length)$('correction-history').append(node('p','Todavía no hay correcciones de juzgado y ciudad.','muted'));
  const facts=$('quality-facts');facts.append(node('p','Radicado del informe · '+(data.case.docket_raw||'Sin registro')),
   node('p','Radicados completos · '+(data.case.dockets.join(' · ')||'Sin completar')),
   node('p','Juzgado · '+(data.case.court||'Sin completar')),node('p','Ciudad · '+(data.case.city||'Sin completar')),
   node('p','Alertas · '+(data.case.issues.map(flag=>issues[flag]).join(' · ')||'Sin alertas de estos controles'),'small muted'));
  if(data.case.issues.includes('radicado_repetido'))facts.append(node('p','El radicado compartido no identifica por sí solo un duplicado. Contrasta ambos expedientes con el informe original antes de decidir.', 'warning small'));
  if(data.case.issues.includes('sin_radicado'))facts.append(node('p','No completes el radicado por inferencia. Conserva el dato del informe y deja constancia de la fuente que falta verificar.', 'warning small'));
  for(const row of source){
   const box=node('details');box.append(node('summary',row.sheet_name+' · fila '+row.row_number));
   const table=node('table','','source-table'),body=node('tbody');
   for(const [key,value]of Object.entries(row.original_cells)){
    if(value===null||value==='')continue;const tr=node('tr');tr.append(node('th',row.batch?.summary?.headers?.[row.sheet_name]?.[key]||key),node('td',String(value)));body.append(tr);
   }
   table.append(body);box.append(table);$('quality-source').append(box);
  }
  if(!source.length)$('quality-source').append(node('p','No hay filas de origen disponibles para esta cuenta.','muted'));
  for(const row of data.reviews){
   const item=node('article','','item');item.append(node('h3',states[row.state]+' · revisión '+row.revision),
    node('p',row.actor_name+' · '+stamp(row.created_at),'small muted'),node('p','Fuente consultada · '+row.locator),node('p',row.note));
   if(row.fingerprint!==data.case.fingerprint)item.append(node('p','Los datos actuales cambiaron desde esta constancia.','small muted'));
   $('quality-history').append(item);
  }
  if(!data.reviews.length)$('quality-history').append(node('p','Todavía no hay constancias de revisión.','muted'));
  await Promise.all([profile.load(data.case,check),followup.load(data.case,check)]);if(!check())return;
  $('quality-detail').scrollIntoView({behavior:'smooth',block:'start'});
 }
 $('quality-search').onsubmit=event=>{event.preventDefault();after=null;back=[];work(list);};
 $('quality-refresh').onclick=()=>{after=null;back=[];work(async check=>{await summary(check);await list(check);});};
 $('quality-next').onclick=()=>{if(next){back.push(after);after=next;work(list);}};
 $('quality-prev').onclick=()=>{if(back.length){after=back.pop();work(list);}};
 $('quality-close').onclick=clearDetail;
 $('quality-open-archive').onclick=()=>{if(selected)onOpenArchive(selected.case.case_id);};
 $('correction-form').onsubmit=event=>{
  event.preventDefault();work(async check=>{
   if(!selected)return;
   const caseId=selected.case.case_id,data={case_id:caseId,fingerprint:selected.case.fingerprint,
    previous_id:selected.corrections[0]?.id||null,court:$('correction-court').value.trim(),city:$('correction-city').value.trim(),
    locator:$('correction-locator').value.trim(),note:$('correction-note').value.trim(),confirm:$('correction-confirm').checked};
   if(data.court===selected.case.court&&data.city===selected.case.city)throw Error('Cambia al menos un dato para guardar la corrección.');
   const signature=JSON.stringify(data);if(correctionPending?.signature!==signature)correctionPending={signature,id:crypto.randomUUID()};
   await getContext().client.registryCorrection('correct',{...data,request_id:correctionPending.id});if(!check())return;
   await summary(check);await list(check);await detail(caseId,check);
   if(check())notice('Corrección registrada. Los valores anteriores se conservan en el historial.');
  });
 };
 $('quality-form').onsubmit=event=>{
  event.preventDefault();work(async check=>{
   if(!selected)return;
   const caseId=selected.case.case_id,data={case_id:caseId,fingerprint:selected.case.fingerprint,
    previous_id:selected.reviews[0]?.id||null,state:$('quality-state').value,locator:$('quality-locator').value.trim(),
    note:$('quality-note').value.trim(),confirm:$('quality-confirm').checked};
   const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
   await call('review',{...data,request_id:pending.id});if(!check())return;
   await summary(check);await list(check);await detail(caseId,check);
   if(check())notice('Constancia guardada con autor, fecha y datos revisados.');
  });
 };
 return{
  openCase(caseId){after=null;back=[];next=null;clearDetail();$('quality-list').replaceChildren();$('quality-page').textContent='Ficha seleccionada desde Control operativo';work(async check=>{await summary(check);await detail(caseId,check);});},
  open(){after=null;back=[];work(async check=>{await summary(check);await list(check);});},
  reset(){epoch++;busy=false;after=null;back=[];next=null;clearDetail();$('quality-list').replaceChildren();
   for(const key of ['total','with_issues','sin_radicado','sin_juzgado','sin_ciudad','radicado_invalido','radicado_repetido','sin_fila_origen','with_current_review'])$('quality-'+key).textContent='–';controls();}
 };
}
