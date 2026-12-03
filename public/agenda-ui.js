import {todayBogota} from '/deadline-board.mjs';
import {monthRange,monthGrid,shiftMonth} from '/agenda-calendar.mjs';
const $=id=>document.getElementById(id),node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;},option=(v,t)=>{const o=node('option',t);o.value=v;return o;};
export function mountAgenda({getContext,notice,onOpenTask,onOpenDeadline}){
 const canUseAgenda=()=>getContext().client?.authenticated&&['abogado','auxiliar','secretaria'].includes(getContext().staff?.role);
 let page=0,next=false,selectedDay=null,busy=false,badgeBusy=false,epoch=0,timer=null;
 const args=()=>({...monthRange($('agenda-month').value),caseId:$('agenda-case').value||null,mine:$('agenda-owner').value==='mine',kind:$('agenda-kind').value||null});
 function controls(){for(const b of $('agenda-panel').querySelectorAll('button'))b.disabled=busy;$('agenda-prev-page').disabled=busy||page===0;$('agenda-next-page').disabled=busy||!next;}
 function drawCalendar(summary){const counts=new Map(summary.days.map(d=>[d.day,d]));$('agenda-calendar').replaceChildren();for(const t of ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'])$('agenda-calendar').append(node('span',t,'calendar-weekday'));
  for(const cell of monthGrid($('agenda-month').value)){const total=counts.get(cell.day),b=node('button',String(Number(cell.day.slice(8))),'calendar-day'+(!cell.inMonth?' outside':'')+(cell.day===summary.today?' today':'')+(cell.day===selectedDay?' selected':''));b.type='button';b.setAttribute('aria-label',cell.day+' · '+(total?.total||0)+' '+(total?.total===1?'pendiente':'pendientes'));b.setAttribute('aria-pressed',String(cell.day===selectedDay));if(total)b.append(node('small',total.total+' '+(total.total===1?'pendiente':'pendientes')));b.onclick=()=>{if(!cell.inMonth)$('agenda-month').value=cell.day.slice(0,7);selectedDay=cell.day;$('agenda-show').value='range';page=0;load();};$('agenda-calendar').append(b);}
 }
 async function load(){if(busy||!canUseAgenda())return;busy=true;const e=epoch;controls();try{const a=args(),scope=$('agenda-show').value;
  const [summary,rows]=await Promise.all([getContext().client.getAgendaSummary(a),getContext().client.listAgenda({...a,from:selectedDay&&scope==='range'?selectedDay:a.from,to:selectedDay&&scope==='range'?selectedDay:a.to,scope,page})]);
  if(e!==epoch||!getContext().client?.authenticated)return;
  for(const [id,key]of [['agenda-overdue','overdue'],['agenda-today','today_count'],['agenda-soon','soon'],['agenda-unreviewed','unreviewed'],['agenda-undated','undated']])$(id).textContent=summary[key];drawCalendar(summary);
  next=rows.length>50;$('agenda-list').replaceChildren();for(const r of rows.slice(0,50)){const a=node('article','','item');const name=getContext().cases.find(c=>c.id===r.case_id)?.title||'Expediente asignado';a.append(node('strong',r.title),node('p',(r.kind==='tarea'?'Compromiso interno':'Término registrado')+' · '+(r.due_on||'Sin fecha')+' · '+name,'small'));
   const labels=[];if(r.due_on<summary.today&&r.due_on)labels.push(r.kind==='tarea'?'Compromiso vencido':'Fecha registrada vencida');if(r.due_on===summary.today)labels.push('Hoy');if(r.unreviewed)labels.push('Fecha propuesta · sin revisión de abogado');if(labels.length)a.append(node('p',labels.join(' · '),'warning small'));if(r.rule_reference)a.append(node('p','Fundamento registrado: '+r.rule_reference,'small muted'));
   const responsible=getContext().staffList?.find(s=>s.user_id===r.assignee_id)?.display_name;if(responsible)a.append(node('p',(r.kind==='tarea'?'Responsable: ':'Abogado titular: ')+responsible,'small muted'));
   const b=node('button',r.kind==='tarea'?'Abrir tarea':'Ver términos del expediente','secondary');b.type='button';b.onclick=()=>r.kind==='tarea'?onOpenTask(r.source_id):onOpenDeadline(r.case_id);a.append(b);$('agenda-list').append(a);}
  if(!rows.length)$('agenda-list').append(node('p','No hay pendientes que coincidan con esta vista.','muted'));
  $('agenda-list-label').textContent=scope==='range'?(selectedDay?'Pendientes del '+selectedDay:'Pendientes del mes seleccionado'):'Vista de avisos: '+$('agenda-show').selectedOptions[0].textContent+' · incluye fechas fuera del mes seleccionado';
  $('agenda-page').textContent='Página '+(page+1);$('agenda-updated').textContent='Actualizada: '+new Date().toLocaleString('es-CO',{timeZone:'America/Bogota'})+' · Hora de Bogotá';
 }catch(err){if(e===epoch){notice(err.message,true);$('agenda-updated').textContent='No se pudo actualizar. Pulse Actualizar para volver a consultar.';}}finally{if(e===epoch){busy=false;controls();}}}
 async function badge(){if(badgeBusy||!canUseAgenda())return;badgeBusy=true;const e=epoch,client=getContext().client;try{const day=todayBogota(),s=await client.getAgendaSummary({from:day,to:day,mine:true});if(e!==epoch||client!==getContext().client)return;const b=$('agenda-badge');b.textContent=s.alerts;b.hidden=!s.alerts;b.title='Mis avisos activos: vencidos, próximos siete días o términos sin revisar';}catch{if(e===epoch){$('agenda-badge').textContent='!';$('agenda-badge').hidden=false;$('agenda-badge').title='No se pudieron actualizar los avisos';}}finally{if(e===epoch)badgeBusy=false;}}
 $('agenda-filter').onsubmit=e=>{e.preventDefault();page=0;selectedDay=null;load();};$('agenda-prev-month').onclick=()=>{try{$('agenda-month').value=shiftMonth($('agenda-month').value,-1);selectedDay=null;page=0;load();}catch(e){notice(e.message,true);}};$('agenda-next-month').onclick=()=>{try{$('agenda-month').value=shiftMonth($('agenda-month').value,1);selectedDay=null;page=0;load();}catch(e){notice(e.message,true);}};
 $('agenda-whole-month').onclick=()=>{selectedDay=null;page=0;$('agenda-show').value='range';load();};$('agenda-prev-page').onclick=()=>{page--;load();};$('agenda-next-page').onclick=()=>{page++;load();};
 for(const b of document.querySelectorAll('[data-agenda-scope]'))b.onclick=()=>{$('agenda-show').value=b.dataset.agendaScope;page=0;load();};
 window.addEventListener('focus',()=>{if(canUseAgenda()){badge();if(!$('agenda-panel').hidden)load();}});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&canUseAgenda()){badge();if(!$('agenda-panel').hidden)load();}});
 return {open(){const current=$('agenda-case').value;$('agenda-case').replaceChildren(option('','Todos los expedientes'),...(getContext().cases||[]).map(c=>option(c.id,c.title)));if([...$('agenda-case').options].some(o=>o.value===current))$('agenda-case').value=current;if(!$('agenda-month').value)$('agenda-month').value=todayBogota().slice(0,7);load();badge();},start(){if(!canUseAgenda())return;if(timer)clearInterval(timer);badge();timer=setInterval(()=>{badge();if(!$('agenda-panel').hidden)load();},60000);},reset(){epoch++;busy=false;badgeBusy=false;if(timer)clearInterval(timer);timer=null;page=0;next=false;selectedDay=null;$('agenda-filter').reset();for(const id of ['agenda-calendar','agenda-list','agenda-case'])$(id).replaceChildren();for(const id of ['agenda-overdue','agenda-today','agenda-soon','agenda-unreviewed','agenda-undated'])$(id).textContent='–';$('agenda-updated').textContent='';$('agenda-list-label').textContent='';$('agenda-page').textContent='';$('agenda-badge').textContent='';$('agenda-badge').hidden=true;controls();}};
}

export function mountHearings({getContext,notice}){
 const panel=$('hearing-panel');
 if(!panel)return {open(){},reset(){}};
 const v=id=>$(id).value;
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const date=instant=>{const p=Object.fromEntries(local.formatToParts(new Date(instant)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;};
 const display=instant=>date(instant).replace('T',' · ')+' (Bogotá)';
 const caseName=id=>getContext().cases.find(c=>c.id===id)?.title||'Expediente asignado';
 const name=id=>getContext().staffList.find(s=>s.user_id===id)?.display_name||'Integrante del expediente';
 const usable=()=>getContext().client?.authenticated&&['abogado','auxiliar','secretaria'].includes(getContext().staff?.role);
 const lawyer=()=>getContext().staff?.role==='abogado';
 let epoch=0,busy=false,page=0,next=false,selected=null,editorCase=null;
 function controls(){
  for(const b of panel.querySelectorAll('button, input, select, textarea'))b.disabled=busy;
  $('hearing-prev').disabled=busy||page===0;$('hearing-next').disabled=busy||!next;
  $('hearing-recent').disabled=busy||!v('hearing-case');$('hearing-new').hidden=!lawyer();
 }
 async function run(fn){
  if(busy||!usable())return;
  const e=epoch,client=getContext().client;busy=true;controls();
  const check=()=>{if(e!==epoch||client!==getContext().client||!usable())throw Error('Sesión terminada');};
  try{await fn(client,check);}catch(error){if(e===epoch)notice(error.message,true);}
  finally{if(e===epoch){busy=false;controls();}}
 }
 function clear(){
  selected=null;editorCase=null;$('hearing-detail').hidden=true;$('hearing-history').replaceChildren();
  $('hearing-form').reset();$('hearing-responsible').replaceChildren();$('hearing-citation').replaceChildren();
 }
 function fillRows(rows){
  $('hearing-list').replaceChildren();
  for(const h of rows){
   const row=node('article','','item');
   row.append(node('strong',h.title),node('p',display(h.starts_at)+' · '+h.modality+' · '+caseName(h.case_id),'small'),
     node('p',(h.status==='cancelada'?'Cancelada':'Programada')+' · Responsable: '+name(h.responsible_id),'small muted'));
   const b=node('button','Ver audiencia e historial','secondary');b.type='button';
   b.onclick=()=>run((client,check)=>detail(h.hearing_id,client,check));row.append(b);$('hearing-list').append(row);
  }
 }
 async function showAgenda(client,check){
  const range=monthRange(v('hearing-month')),caseId=v('hearing-case')||null;
  const rows=await client.listHearings({...range,caseId,mine:v('hearing-scope')==='mine',page});check();
  next=rows.length>50;fillRows(rows.slice(0,50));
  if(!rows.length)$('hearing-list').append(node('p','No hay audiencias programadas para esta consulta.','muted'));
 }
 function addCitation(row,version){
  const button=node('button','Descargar citación','secondary');button.type='button';
  button.onclick=()=>run(async(client,check)=>{
   const documents=await client.listDocuments(version.case_id);check();
   const doc=documents.find(d=>d.id===version.citation_id);
   if(!doc)throw Error('La citación ya no está disponible para tu cuenta.');
   const data=await client.downloadDocument(doc);check();
   const url=URL.createObjectURL(data.blob),a=document.createElement('a');
   a.href=url;a.download=doc.object_path.split('/').at(-1);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  row.append(button);
 }
 async function editor(caseId,current,client,check){
  $('hearing-form').hidden=true;
  if(!lawyer()||current?.status==='cancelada')return;
  const c=getContext().cases.find(x=>x.id===caseId);
  if(!c)throw Error('Seleccione un expediente accesible');
  const [membership,docs]=await Promise.all([client.listMembers(caseId),client.listDocuments(caseId)]);check();
  const users=new Set([c.owner_id,...membership.map(m=>m.user_id)]);
  const people=getContext().staffList.filter(s=>s.active&&users.has(s.user_id)&&['abogado','auxiliar','secretaria'].includes(s.role));
  const citations=docs.filter(d=>d.classification==='administrativo');
  $('hearing-responsible').replaceChildren(option('','Seleccione un responsable'),...people.map(s=>option(s.user_id,s.display_name)));
  $('hearing-citation').replaceChildren(option('','Seleccione una citación'),...citations.map(d=>option(d.id,d.title)));
  editorCase=caseId;
  $('hearing-form-case').textContent=c.title+(citations.length?'':' · Incorpora antes la citación administrativa.');
  $('hearing-title').value=current?.title||'';$('hearing-start').value=current?date(current.starts_at):'';
  $('hearing-modality').value=current?.modality||'virtual';$('hearing-responsible').value=current?.responsible_id||'';
  $('hearing-citation').value=current?.citation_id||'';$('hearing-note').value='';
  $('hearing-save').textContent=current?'Guardar nueva fecha':'Registrar audiencia';
  $('hearing-cancel').hidden=!current;$('hearing-form').hidden=false;
 }
 async function detail(id,client,check){
  const history=await client.listHearingHistory(id);check();
  if(!history.length)throw Error('La audiencia ya no está disponible.');
  selected=history.at(-1);editorCase=null;
  $('hearing-detail-title').textContent='Historial: '+selected.title;
  $('hearing-history').replaceChildren();
  for(const h of history){
   const article=node('article','','item');
   article.append(node('strong','Versión '+h.revision+' · '+(h.status==='cancelada'?'Cancelada':'Programada')),
     node('p',display(h.starts_at)+' · '+h.modality+' · '+name(h.responsible_id),'small'),
     node('p',h.change_note,'small'),node('p','Registró: '+name(h.created_by)+' · '+display(h.created_at),'small muted'));
   addCitation(article,h);$('hearing-history').append(article);
  }
  $('hearing-detail').hidden=false;
  await editor(selected.case_id,selected,client,check);
 }
 async function save(client,check,cancel=false){
  const current=selected;
  if(!lawyer()||!editorCase||cancel&&!current)return;
  const fromForm=v('hearing-start');
  if(!cancel&&!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fromForm))throw Error('Indique la fecha y hora de Bogotá');
  // Colombia uses UTC-05:00 throughout the supported scheduling range.
  const instant=new Date(cancel?current.starts_at:fromForm+':00-05:00');
  if(!Number.isFinite(instant.valueOf())||!cancel&&date(instant)!==fromForm)throw Error('Fecha de audiencia inválida');
  const saved=await client.saveHearing({hearingId:current?.hearing_id,previousId:current?.id,caseId:editorCase,
   responsibleId:cancel?current.responsible_id:v('hearing-responsible'),citationId:cancel?current.citation_id:v('hearing-citation'),
   title:cancel?current.title:v('hearing-title'),startsAt:instant.toISOString(),modality:cancel?current.modality:v('hearing-modality'),
   note:v('hearing-note'),status:cancel?'cancelada':'programada'});check();
  notice(cancel?'Audiencia cancelada; historial conservado.':current?'Audiencia reprogramada; historial conservado.':'Audiencia registrada.');
  await detail(saved.hearing_id,client,check);
  if(!cancel)$('hearing-month').value=date(saved.starts_at).slice(0,7);
  page=0;await showAgenda(client,check);
 }
 $('hearing-filter').onsubmit=e=>{e.preventDefault();page=0;clear();run(showAgenda);};
 $('hearing-case').onchange=()=>{clear();controls();};
 $('hearing-recent').onclick=()=>run(async(client,check)=>{
  const rows=await client.listRecentHearingVersions(v('hearing-case'));check();
  const id=new Set(),recent=[];
  for(const row of rows.slice(0,100))if(!id.has(row.hearing_id)){id.add(row.hearing_id);recent.push(row);}
  page=0;next=false;fillRows(recent);
  $('hearing-list').prepend(node('p','Historial reciente del expediente · hasta 100 revisiones consultadas, incluidas cancelaciones.','muted'));
 });
 $('hearing-prev').onclick=()=>{page--;clear();run(showAgenda);};
 $('hearing-next').onclick=()=>{page++;clear();run(showAgenda);};
 $('hearing-new').onclick=()=>run(async(client,check)=>{
  clear();if(!v('hearing-case'))throw Error('Seleccione el expediente antes de crear una audiencia.');
  $('hearing-detail-title').textContent='Nueva audiencia';$('hearing-detail').hidden=false;
  await editor(v('hearing-case'),null,client,check);
 });
 $('hearing-form').onsubmit=e=>{e.preventDefault();run((client,check)=>save(client,check));};
 $('hearing-cancel').onclick=()=>{if(!$('hearing-note').reportValidity())return;run((client,check)=>save(client,check,true));};
 return {open(){if(!usable())return;const old=v('hearing-case');
  $('hearing-case').replaceChildren(option('','Todos los expedientes'),...getContext().cases.map(c=>option(c.id,c.title)));
  if([...$('hearing-case').options].some(o=>o.value===old))$('hearing-case').value=old;
  if(!v('hearing-month'))$('hearing-month').value=todayBogota().slice(0,7);
  run(showAgenda);
 },reset(){epoch++;busy=false;next=false;page=0;clear();$('hearing-filter').reset();$('hearing-list').replaceChildren();controls();}};
}
