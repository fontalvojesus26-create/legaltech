const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const flags={sin_radicado:'Sin radicado completo',sin_juzgado:'Sin juzgado',sin_ciudad:'Sin ciudad',radicado_invalido:'Formato de radicado por revisar',radicado_repetido:'Radicado compartido',sin_fila_origen:'Sin fila de origen',sin_partes:'Partes pendientes',sin_cuantia:'Estado de cuantía pendiente',sin_seguimiento:'Seguimiento pendiente',responsable_no_habilitado:'Responsable por actualizar',ficha_por_revisar:'Fuente de ficha por revisar',seguimiento_por_revisar:'Fuente de seguimiento por revisar',sin_pdf:'Sin PDF incorporado'};
const amountStates={no_registrada:'Sin registrar',indeterminada:'Indeterminada',sin_cuantia:'Proceso sin cuantía'};
const metrics=['total','with_pending','with_parties','with_amount_status','with_followup','with_eligible_responsible','with_pdfs','pdfs'];
export function mountOperations({getContext,notice,onOpenCase,onOpenArchive}){
 let epoch=0,busy=false,after=null,next=null,back=[];
 const allowed=()=>getContext().client?.authenticated&&getContext().access?.is_admin===true;
 function controls(){for(const el of $('operations-panel').querySelectorAll('button,input,select'))el.disabled=busy;$('operations-prev').disabled=busy||!back.length;$('operations-next').disabled=busy||!next;}
 async function work(fn){
  if(busy||!allowed())return;
  const generation=epoch,check=()=>generation===epoch&&allowed();busy=true;controls();
  try{await fn(check);}catch(error){if(check()){$('operations-consulted').textContent='No se completó la actualización. Vuelve a consultar.';notice(error.message,true);}}
  finally{if(generation===epoch){busy=false;controls();}}
 }
 async function summary(check){
  const data=await getContext().client.operations('summary');if(!check())return;
  for(const key of metrics)$('operations-'+key).textContent=data[key];
  $('operations-changed').textContent=data.with_changed_sources+' expedientes con datos de origen cambiados desde su ficha o seguimiento.';
  $('operations-consulted').textContent='Consultado en Supabase · '+new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(data.consulted_at));
 }
 async function list(check){
  const rows=await getContext().client.operations('list',{filter:$('operations-filter').value,query:$('operations-query').value.trim(),after});if(!check())return;
  $('operations-list').replaceChildren();next=rows.length>20?rows[19].case_id:null;
  for(const row of rows.slice(0,20)){
   const item=node('article','','operation-case'),head=node('div','','operation-heading');
   head.append(node('h3',row.claimant_label),node('span',row.archived_pdfs+' PDF incorporados',row.archived_pdfs?'quality-tag clear':'quality-tag'));item.append(head,
    node('p',row.dockets.length?row.dockets.join(' · '):row.docket_raw||'Radicado pendiente','small'),node('p',[row.court||'Juzgado pendiente',row.city||'Ciudad pendiente'].join(' · '),'small muted'));
   const facts=node('div','','operation-facts');
   facts.append(node('p','Partes registradas · '+row.parties_count),node('p','Cuantía · '+(row.amount_status==='determinada'?row.currency+' '+row.amount:amountStates[row.amount_status])),
    node('p','Responsable · '+(row.responsible_name||'Sin registrar')+(row.responsible_name&&!row.responsible_eligible?' · Requiere actualización':'')),
    node('p','Estado procesal · '+(row.procedural_state||'Sin registrar')+(row.as_of?' · Verificado al '+row.as_of:'')));
   item.append(facts);if(row.next_step)item.append(node('p','Próximo paso · '+row.next_step,'small'));
   const tags=node('div','','quality-tags');for(const flag of row.pending)tags.append(node('span',flags[flag]||flag,'quality-tag'));
   if(!row.pending.length)tags.append(node('span','Sin pendientes de estos controles','quality-tag clear'));item.append(tags);
   const actions=node('div','','row wrap'),edit=node('button','Abrir ficha','secondary'),files=node('button','Abrir archivo','secondary');edit.type=files.type='button';
   edit.onclick=()=>onOpenCase(row.case_id);files.onclick=()=>onOpenArchive(row.case_id);actions.append(edit,files);item.append(actions);$('operations-list').append(item);
  }
  if(!rows.length)$('operations-list').append(node('p','No hay expedientes que coincidan con estos filtros.','empty-state'));
  $('operations-page').textContent='Página '+(back.length+1);controls();
 }
 $('operations-search').onsubmit=event=>{event.preventDefault();after=null;back=[];work(list);};
 $('operations-refresh').onclick=()=>{after=null;back=[];work(async check=>{await summary(check);await list(check);});};
 $('operations-prev').onclick=()=>{if(back.length){after=back.pop();work(list);}};
 $('operations-next').onclick=()=>{if(next){back.push(after);after=next;work(list);}};
 return{open(){after=null;back=[];work(async check=>{await summary(check);await list(check);});},reset(){
  epoch++;busy=false;after=null;next=null;back=[];$('operations-list').replaceChildren();
  for(const key of metrics)$('operations-'+key).textContent='–';$('operations-consulted').textContent='';$('operations-changed').textContent='';controls();
 }};
}
