import {findJudicialClosureNotices}from '/judicial-closure-catalog.mjs';
import {TERM_RULE,TERM_CALENDAR,TERM_SOURCES,CPACA_RULE,CPACA_BASIS,CPACA_SOURCES,CPACA_APPEAL_RULE,CPACA_APPEAL_MODE,CPACA_APPEAL_BASIS,CPACA_APPEAL_SOURCES,normalizeTermInput}from '/term-calendar.mjs';
const states={proposed:'Propuesta pendiente',approved:'Aprobada e incorporada',cancelled:'Propuesta descartada'};
const date=v=>new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v));
const profiles={
 cgp:{rule:TERM_RULE},
 cpaca:{rule:CPACA_RULE,mode:'art199_electronica',days:30,basis:CPACA_BASIS,sources:CPACA_SOURCES},
 apelacion:{rule:CPACA_APPEAL_RULE,mode:CPACA_APPEAL_MODE,days:10,basis:CPACA_APPEAL_BASIS,sources:CPACA_APPEAL_SOURCES}
};
export function mountTermCalculator({getContext,notice,onApproved}){
 const $=id=>document.getElementById(id),node=(tag,value='',cls='')=>{const n=document.createElement(tag);n.textContent=value;n.className=cls;return n;};
 let busy=false,epoch=0,page=0,preview=null,requestId=null,selected=null;
 const lawyer=()=>getContext().staff?.role==='abogado',canUse=()=>getContext().client?.authenticated&&['abogado','auxiliar'].includes(getContext().staff?.role);
 const call=(action,data={})=>getContext().client.termCalculation(action,data);
 async function work(fn){if(busy||!canUse())return;const e=epoch;busy=true;try{await fn(()=>e===epoch&&canUse());}catch(error){if(e===epoch)notice(error.message,true);}finally{if(e===epoch)busy=false;}}
 function link(title,url){const a=node('a',title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
 function clearPreview(){preview=null;requestId=null;$('tc-preview').replaceChildren();$('tc-preview').hidden=true;}
 const currentProfile=()=>profiles[$('tc-profile').value];
 const isCpaca=()=>Boolean(currentProfile().mode);
 function profile(){
  const cpaca=isCpaca(),config=currentProfile(),appeal=config.rule===CPACA_APPEAL_RULE;
  $('tc-profile-intro').textContent=appeal?'Apelación de sentencia de primera instancia. Cuenta 10 días hábiles para interponer y sustentar el recurso, incluyendo el primer día cotejado.':cpaca?'Traslado inicial de la demanda contencioso administrativa. Cuenta 30 días hábiles e incluye el primer día cotejado.':'Término ordinario CGP en días, fuera de audiencia. Cuenta desde el día siguiente a la fecha base cotejada.';
  $('tc-profile-scope').textContent=appeal?'Piloto para sentencias CPACA de primera instancia notificadas fuera de audiencia, bajo el trámite ordinario del artículo 247. Verifica la notificación, su eficacia y el primer día hábil en el expediente. Usa el registro manual para actuaciones de audiencia, regímenes especiales o situaciones que alteren el término.':cpaca?'Para expedientes contencioso administrativos con notificación personal electrónica del auto admisorio bajo el artículo 199. El abogado debe verificar las notificaciones requeridas y el primer día del traslado común en el expediente. Este perfil no calcula el inicio desde el envío de un correo, ni cubre artículo 200, reforma, ampliación por dictamen, caducidad o interrupciones y suspensiones particulares. Usa el registro manual para otros supuestos.':'Para asuntos civiles, comerciales, de familia o agrarios registrados en «Otra». No cubre términos comunes, de audiencia, meses o años, caducidad, prescripción, tutelas, recursos que interrumpen el término ni suspensiones particulares. No calcula la eficacia de notificaciones electrónicas ni la hora límite de presentación.';
  $('tc-base-label').textContent=appeal?'Primer día hábil de la apelación, cotejado en el expediente':cpaca?'Primer día hábil del traslado, cotejado en el expediente':'Fecha base cotejada — se cuenta desde el día siguiente';
  $('tc-base').min=cpaca?'2026-01-02':'2026-01-01';$('tc-base').max=cpaca?'2028-12-31':'2028-12-30';
  $('tc-basis-label').textContent=cpaca?'Fundamento del perfil CPACA':'Norma o providencia que concede la cantidad de días';
  $('tc-trigger-label').textContent=appeal?'Referencia de la sentencia y su notificación, y cómo cotejaste el primer día hábil':cpaca?'Constancia del despacho: referencia y cómo verificaste el primer día del traslado común':'Por qué esta es la fecha base efectiva';
  $('tc-scope-label').textContent=appeal?'Confirmo que se trata de la apelación ordinaria de una sentencia de primera instancia notificada fuera de audiencia. Cotejé la notificación y el primer día hábil y verifiqué que el término corre sin alteraciones particulares.':cpaca?'Confirmo que es el traslado inicial de la demanda bajo los artículos 172 y 199 del CPACA. Verifiqué las notificaciones requeridas, el primer día del traslado común y que no hay una ampliación, interrupción o suspensión particular que cambie el conteo.':'Confirmo que es un plazo ordinario CGP en días, fuera de audiencia, no común, sin interrupciones ni suspensiones particulares.';
  $('tc-days').readOnly=cpaca;$('tc-basis').readOnly=cpaca;if(cpaca){$('tc-days').value=String(config.days);$('tc-basis').value=config.basis;}
  $('tc-sources').replaceChildren();for(const source of [...(config.sources||[]),...TERM_SOURCES]){const p=node('p');p.append(link(source.title,source.url));$('tc-sources').append(p);}
 }
 function cases(preferred=''){
  const rows=(getContext().cases||[]).filter(c=>c.specialty===(isCpaca()?'administrativo':'otro'));
  const empty=node('option',isCpaca()?'Selecciona un expediente contencioso administrativo':'Selecciona un expediente CGP registrado en Otra');empty.value='';$('tc-case').replaceChildren(empty);
  for(const c of rows){const option=node('option',c.title);option.value=c.id;$('tc-case').append(option);}
  if(rows.some(c=>c.id===preferred))$('tc-case').value=preferred;
 }
 const noticeEffects={suspension_con_excepciones:'Suspensión con excepciones',cierre_fisico_sin_suspension:'Cierre físico sin suspensión',cierre_con_exclusion_de_terminos:'Cierre con exclusión del día de los términos',terminacion_de_suspension:'Terminación de la suspensión'};
 const noticesPanel=$('tc-notices-panel'),noticesForm=$('tc-notices-form'),noticesBox=$('tc-notices-result');
 function clearNotices(){noticesForm?.reset();noticesBox?.replaceChildren();}
 // Older registered shells intentionally have no notices markup; the calculator still mounts.
 if(noticesPanel&&noticesForm&&noticesBox){
  noticesForm.addEventListener('input',()=>noticesBox.replaceChildren());
  noticesForm.onsubmit=e=>{
  e.preventDefault();if(!canUse())return;
  noticesBox.replaceChildren();
  try{
   const found=findJudicialClosureNotices({officeCode:$('tc-notices-office').value.trim()||null,from:$('tc-notices-from').value,to:$('tc-notices-to').value});
   noticesBox.append(node('p','Cobertura parcial · Requiere cotejo jurídico. '+found.warning,'small warning'));
   if(!found.notices.length){noticesBox.append(node('p','No hay coincidencias en esta muestra. Consulta el acuerdo o la constancia del despacho.','small'));return;}
   const list=node('ul');
   for(const n of found.notices){
    const item=node('li');item.append(link(n.act,n.source),document.createTextNode(' · '+noticeEffects[n.effect]+' · '+n.from+(n.from===n.to?'':' a '+n.to)+'. '+n.note));list.append(item);
   }
   noticesBox.append(list);
  }catch(error){noticesBox.append(node('p',error.message,'small error'));}
  };
  noticesPanel.hidden=false;
 }
 function clearInputs(){
  clearNotices();
  for(const id of ['tc-title','tc-court','tc-base','tc-days','tc-basis','tc-trigger','tc-calendar-note'])$(id).value='';
  $('tc-scope').checked=false;$('tc-calendar').checked=false;$('tc-closures').replaceChildren();profile();
 }
 function input(){const config=currentProfile();return normalizeTermInput({rule_version:config.rule,calendar_version:TERM_CALENDAR,title:$('tc-title').value,court:$('tc-court').value,...(config.mode?{first_day:$('tc-base').value,notification_mode:config.mode}:{base_on:$('tc-base').value}),days:Number($('tc-days').value),basis:$('tc-basis').value,trigger_note:$('tc-trigger').value,calendar_note:$('tc-calendar-note').value,confirm_scope:$('tc-scope').checked,confirm_calendar:$('tc-calendar').checked,closures:[...$('tc-closures').children].map(row=>Object.fromEntries(['from','to','reason','source'].map(key=>[key,row.querySelector('[data-field="'+key+'"]').value])))});}
 function explain(result,box){
  box.append(node('div','RESULTADO PROPUESTO','eyebrow'),node('h3',result.due_on),node('p',(result.first_day?result.days+' días hábiles, contando '+result.first_day+' como día 1.':result.days+' días contados desde el día siguiente a '+result.base_on+'.')+' La fecha depende del perfil y las constancias indicadas.','small'));
  const trace=node('details');trace.append(node('summary','Ver cómputo día por día · '+result.steps.length+' fechas'));const scroll=node('div','','term-trace'),table=node('table'),head=node('thead'),header=node('tr');for(const label of ['Fecha','Cómputo','Motivo'])header.append(node('th',label));head.append(header);table.append(head);const body=node('tbody');
  for(const step of result.steps){const row=node('tr');row.append(node('td',step.day),node('td',step.included?'Día '+step.count:'Excluido'));const reason=node('td');if(step.included)reason.textContent='Día hábil según el calendario aplicado';else for(const [i,r]of step.reasons.entries()){if(i)reason.append(document.createTextNode(' · '));reason.append(link(r.label,r.source));}row.append(reason);body.append(row);}table.append(body);scroll.append(table);trace.append(scroll);box.append(trace);
 }
 function addClosure(){if($('tc-closures').children.length>=20){notice('Puedes registrar hasta 20 períodos.',true);return;}const box=node('fieldset','','term-closure');box.append(node('legend','Período de cierre adicional'));const uid=crypto.randomUUID();for(const [key,title,type,min,max]of [['from','Desde','date'],['to','Hasta, inclusive','date'],['reason','Motivo o acuerdo','text',5,250],['source','Enlace oficial del cierre','url',10,1200]]){const f=node('input');f.type=type;f.dataset.field=key;f.required=true;f.id='tc-'+uid+'-'+key;if(min){f.minLength=min;f.maxLength=max;}if(type==='date'){f.min='2026-01-01';f.max='2028-12-31';}const label=node('label',title);label.htmlFor=f.id;box.append(label,f);}const remove=node('button','Quitar período','secondary');remove.type='button';remove.onclick=()=>{box.remove();clearPreview();};box.append(remove);$('tc-closures').append(box);clearPreview();}
 async function history(check){const id=$('tc-case').value;if(!id){$('tc-history').textContent='Selecciona un expediente para consultar sus propuestas.';$('tc-prev').disabled=true;$('tc-next').disabled=true;$('tc-page').textContent='';return;}const rows=await call('list',{case_id:id,page});if(!check()||$('tc-case').value!==id)return;$('tc-history').replaceChildren();for(const r of rows.slice(0,20)){const item=node('article','','item'),b=node('button','Abrir propuesta','secondary');b.type='button';b.onclick=()=>work(async check=>{const p=await call('detail',{proposal_id:r.id});if(check())showProposal(p);});item.append(node('b',r.title),node('p',r.due_on+' · '+states[r.state]+' · '+date(r.created_at),'small'),b);$('tc-history').append(item);}if(!rows.length)$('tc-history').append(node('p','Aún no hay propuestas guardadas.','empty-state'));$('tc-prev').disabled=page===0;$('tc-next').disabled=rows.length<=20;$('tc-page').textContent='Página '+(page+1);}
 function showProposal(p){
  selected=p;const box=$('tc-detail');box.replaceChildren();box.hidden=false;box.append(node('h3',p.params.title),node('p',states[p.state]+' · Guardada: '+date(p.created_at),'small'));const previousCalendar=p.params.calendar_version!==TERM_CALENDAR;
  if(previousCalendar)box.append(node('p','Calendario anterior: conserva este registro como histórico. Coteja el término con el calendario vigente antes de usarlo; no se modificó la agenda.','small error'));
  explain(p.result,box);
  for(const [label,value]of [['Despacho',p.params.court],['Fundamento',p.params.basis],[p.params.first_day?'Constancia del primer día cotejado':'Fecha base cotejada',p.params.trigger_note],['Calendario del despacho',p.params.calendar_note],['Regla',p.params.rule_version],['Calendario',p.params.calendar_version],['Huella del cálculo',p.fingerprint]])box.append(node('p',label+': '+value,'small'));
  if(p.reviewed_at)box.append(node('p',(p.state==='cancelled'?'Descartada':'Aprobada')+' por '+(getContext().staffList?.find(s=>s.user_id===p.reviewed_by)?.display_name||'Abogado autorizado')+' · '+date(p.reviewed_at),'small muted'),node('p',p.review_note,'small'));
  if(p.state==='approved')box.append(node('p',p.agenda_matches?'El término de la agenda mantiene los datos de este cálculo.':'Los datos actuales de la agenda difieren del cálculo aprobado o ya no conservan su revisión. Revisa ambos registros.','small '+(p.agenda_matches?'success':'warning')));
  if(p.state!=='proposed'||!lawyer()){box.scrollIntoView({behavior:'smooth',block:'start'});return;}
  const form=node('form'),note=node('textarea');note.required=true;note.minLength=10;note.maxLength=1500;note.id='tc-review-note';const label=node('label','Constancia de revisión del abogado');label.htmlFor=note.id;const cb=node('input');cb.type='checkbox';cb.className='check-input';cb.required=true;cb.id='tc-review-confirm';const consent=node('label');consent.htmlFor=cb.id;consent.append(cb,document.createTextNode(' Revisé la fuente original, la fecha base, el fundamento, el perfil, todos los cierres y cada día del cómputo.'));const approve=node('button','Aprobar e incorporar a la agenda');approve.type='submit';const cancel=node('button','Descartar propuesta','secondary');cancel.type='button';const discard=node('input');discard.type='checkbox';discard.className='check-input';discard.id='tc-discard-confirm';const discardLabel=node('label');discardLabel.htmlFor=discard.id;discardLabel.append(discard,document.createTextNode(' Confirmo descartar esta propuesta y conservar su constancia en el historial.'));
  const submit=action=>work(async check=>{if(action==='approve'&&(previousCalendar||!form.reportValidity()))return;if(action==='cancel'&&(!note.reportValidity()||!discard.checked)){notice('Deja una constancia y confirma que deseas descartar la propuesta.',true);return;}approve.disabled=true;cancel.disabled=true;try{const result=await call(action,{proposal_id:p.id,fingerprint:p.fingerprint,revision:p.revision,note:note.value,confirm_review:action==='cancel'?discard.checked:cb.checked});if(!check())return;showProposal(result);await history(check);if(action==='approve')await onApproved?.(p.case_id);notice(action==='approve'?'Cálculo aprobado e incorporado una sola vez a la agenda.':'Propuesta descartada; su historial se conserva.');}finally{approve.disabled=false;cancel.disabled=false;}});
  approve.hidden=previousCalendar;consent.hidden=previousCalendar;form.onsubmit=e=>{e.preventDefault();submit('approve');};cancel.onclick=()=>submit('cancel');form.append(label,note,consent,approve,discardLabel,cancel);box.append(form);box.scrollIntoView({behavior:'smooth',block:'start'});
 }
 $('tc-form').addEventListener('input',clearPreview);$('tc-add-closure').onclick=addClosure;
 $('tc-form').onsubmit=e=>{e.preventDefault();work(async check=>{const params=input(),caseId=$('tc-case').value,result=await call('preview',{case_id:caseId,params});if(!check()||$('tc-case').value!==caseId||JSON.stringify(input())!==JSON.stringify(params))return;preview={...result,caseId};requestId=crypto.randomUUID();const box=$('tc-preview');box.replaceChildren();box.hidden=false;explain(result.result,box);box.append(node('p','Propuesta sin aprobación jurídica. Revisa el detalle antes de guardarla.','warning small'));if(lawyer()){const save=node('button','Guardar propuesta para revisión');save.type='button';save.onclick=()=>work(async check=>{if(!preview)return;save.disabled=true;try{const p=await call('save',{case_id:preview.caseId,request_id:requestId,params:preview.params,fingerprint:preview.fingerprint});if(check()){clearPreview();showProposal(p);await history(check);notice('Propuesta guardada. Todavía no se creó un término en la agenda.');}}finally{save.disabled=false;}});box.append(save);}});};
 function changed(){epoch++;busy=false;page=0;selected=null;$('tc-detail').replaceChildren();$('tc-detail').hidden=true;$('tc-history').replaceChildren();clearPreview();clearInputs();work(history);}
 $('tc-case').onchange=changed;$('tc-profile').onchange=()=>{cases();changed();};$('tc-refresh').onclick=()=>work(async check=>{await history(check);if(selected){const p=await call('detail',{proposal_id:selected.id});if(check())showProposal(p);}});$('tc-prev').onclick=()=>{page=Math.max(0,page-1);work(history);};$('tc-next').onclick=()=>{page++;work(history);};
 profile();
 return{openProposal(proposalId){epoch++;busy=false;work(async check=>{const p=await call('detail',{proposal_id:proposalId});if(!check())return;
  $('tc-profile').value=Object.keys(profiles).find(key=>profiles[key].rule===p.params.rule_version)||'cgp';clearInputs();cases(p.case_id);
  if($('tc-case').value!==p.case_id){const option=node('option',getContext().cases.find(c=>c.id===p.case_id)?.title||'Expediente autorizado');option.value=p.case_id;$('tc-case').append(option);$('tc-case').value=p.case_id;}
  page=0;$('tc-body').hidden=false;$('tc-permission').hidden=true;clearPreview();showProposal(p);await history(check);
 });},open(){const allowed=canUse();$('tc-permission').hidden=allowed;$('tc-body').hidden=!allowed;if(!allowed)return;const old=$('tc-case').value;profile();cases(old);if($('tc-case').value!==old){clearPreview();clearNotices();$('tc-detail').hidden=true;selected=null;}work(history);},reset(){epoch++;busy=false;page=0;selected=null;clearPreview();clearNotices();$('tc-form').reset();for(const id of ['tc-closures','tc-history','tc-case','tc-detail'])$(id).replaceChildren();$('tc-detail').hidden=true;profile();}};
}
