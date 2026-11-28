import{todayBogota}from '/deadline-board.mjs';
const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const stamp=t=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(t));
export function mountCaseFollowup({getContext,notice,run,onSaved}){
 let selected=null,latest=null,pending=null;
 function reset(){
  selected=null;latest=null;pending=null;$('followup-form').reset();
  for(const id of ['followup-current','followup-history','followup-responsible','followup-availability'])$(id).replaceChildren();
  $('followup-as-of').value=todayBogota();$('followup-as-of').max=todayBogota();
 }
 function snapshot(v,container){
  container.append(node('p','Responsable de seguimiento · '+v.responsible_name),node('p','Estado procesal · '+v.procedural_state),node('p','Verificado al · '+v.as_of));
  if(v.next_step)container.append(node('p','Próximo paso · '+v.next_step));
 }
 $('followup-form').onsubmit=event=>{
  event.preventDefault();run(async check=>{
   if(!selected)return;
   const caseId=selected.case_id,data={case_id:caseId,previous_id:latest?.id||null,fingerprint:selected.fingerprint,
    responsible_id:$('followup-responsible').value,procedural_state:$('followup-state').value.trim(),as_of:$('followup-as-of').value,
    next_step:$('followup-next').value.trim(),locator:$('followup-locator').value.trim(),note:$('followup-note').value.trim(),confirm:$('followup-confirm').checked};
   const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
   await getContext().client.caseFollowup('save',{...data,request_id:pending.id});if(!check())return;
   await onSaved(caseId,check);if(check())notice('Responsable y estado procesal guardados con su fuente e historial.');
  });
 };
 return{reset,async load(caseInfo,check){
  const data=await getContext().client.caseFollowup('get',{case_id:caseInfo.case_id});if(!check())return;
  reset();selected=caseInfo;latest=data.versions[0]||null;
  const choice=node('option','Selecciona un abogado con acceso');choice.value='';$('followup-responsible').append(choice);
  for(const c of data.candidates){const o=node('option',c.display_name);o.value=c.user_id;$('followup-responsible').append(o);}
  if(!data.candidates.length)$('followup-availability').textContent='No hay abogados habilitados para este expediente. Revisa sus asignaciones en Equipo.';
  if(latest){
   const eligible=data.candidates.some(c=>c.user_id===latest.responsible_id);
   if(!eligible){
    const old=node('option',latest.responsible_name+' · Ya no habilitado para este expediente');old.value=latest.responsible_id;old.disabled=true;$('followup-responsible').append(old);
    $('followup-availability').textContent='El responsable de la última versión ya no está habilitado para este expediente. Selecciona otro abogado autorizado.';
   }
   $('followup-responsible').value=latest.responsible_id;$('followup-state').value=latest.procedural_state;$('followup-as-of').value=latest.as_of;$('followup-next').value=latest.next_step;
   $('followup-current').append(node('p','Versión '+latest.revision+' · '+latest.actor_name+' · '+stamp(latest.created_at),'small muted'));snapshot(latest,$('followup-current'));
   if(latest.source_fingerprint!==caseInfo.fingerprint)$('followup-current').append(node('p','Los datos del expediente cambiaron desde este seguimiento. Revisa su fuente antes de actualizarlo.','small muted'));
  }else $('followup-current').append(node('p','Todavía no hay un seguimiento registrado para este expediente.','muted'));
  for(const v of data.versions){const entry=node('article','','item');entry.append(node('h3','Seguimiento · versión '+v.revision),node('p',v.actor_name+' · '+stamp(v.created_at),'small muted'));snapshot(v,entry);entry.append(node('p','Fuente · '+v.locator),node('p',v.note));$('followup-history').append(entry);}
  if(!data.versions.length)$('followup-history').append(node('p','Las actualizaciones guardadas aparecerán aquí.','muted'));
 }};
}
