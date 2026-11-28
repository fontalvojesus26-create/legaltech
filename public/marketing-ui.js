import {marketingWhatsAppUrl} from '/marketing-contact.mjs';
import {todayBogota} from '/deadline-board.mjs';
const stages={nuevo:'Nuevo',contactado:'Contactado',evaluacion:'En evaluación',contratado:'Contratado',descartado:'Descartado'};
export function mountMarketing({getContext,notice}){
 const $=id=>document.getElementById(id),value=id=>$(id).value.trim();
 let page=0,rows=[],selected=null,epoch=0,saving=false,hasNext=false;
 const allowed=()=>getContext().access?.marketing===true;
 function el(tag,text,cls=''){const n=document.createElement(tag);n.textContent=String(text??'');if(cls)n.className=cls;return n;}
 async function safe(work){try{if(!allowed())throw Error('Acceso privado de Marketing no autorizado');await work();}catch(e){notice(e.message,true);}}
 function blank(){selected=null;$('mk-form').reset();$('mk-received').value=todayBogota();$('mk-stage').value='nuevo';$('mk-stage').disabled=true;$('mk-editor-title').textContent='Nuevo caso de Marketing';$('mk-version').textContent='El registro comenzará como nuevo.';$('mk-history').replaceChildren();$('mk-editor').hidden=false;}
 function edit(row){
  selected=row;$('mk-editor').hidden=false;$('mk-editor-title').textContent=row.contact_name;
  for(const [id,key]of Object.entries({'mk-name':'contact_name','mk-phone':'phone','mk-email':'email','mk-source':'source','mk-campaign':'campaign','mk-received':'received_on','mk-stage':'stage','mk-followup':'follow_up_on','mk-summary':'summary'}))$(id).value=row[key]||'';
  $('mk-stage').disabled=false;$('mk-note').value='';$('mk-version').textContent=`Versión ${row.revision} · ${new Date(row.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}`;
 }
 async function history(row){
  const ticket=epoch,context=getContext();const versions=await context.client.listMarketingHistory(row.intake_id);
  if(ticket!==epoch||!allowed()||selected?.intake_id!==row.intake_id)return;
  $('mk-history').replaceChildren();
  for(const v of versions){const item=el('details','','item');item.append(el('summary',`Versión ${v.revision} · ${stages[v.stage]} · ${new Date(v.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}`));
   item.append(el('p',v.change_note),el('p',`${v.contact_name} · ${v.phone||v.email} · ${v.source}${v.campaign?' / '+v.campaign:''}`,'small muted'),el('p',v.summary),el('p',`Recepción: ${v.received_on} · Próxima gestión: ${v.follow_up_on||'Sin programar'} · Autor: ${v.created_by}`,'small muted'));$('mk-history').append(item);}
 }
 async function load(){
  if(!allowed())return;const ticket=++epoch;
  const result=await getContext().client.listMarketing({stage:value('mk-filter')||null,query:value('mk-query'),followup:value('mk-followup-filter'),page});
  if(ticket!==epoch||!allowed())return;
  rows=result.slice(0,50);hasNext=result.length>50;
  $('mk-list').replaceChildren();$('mk-page').textContent=`Página ${page+1} · ${rows.length} casos en esta página`;
  $('mk-prev').disabled=page===0;$('mk-next').disabled=!hasNext;
  const today=todayBogota();$('mk-count').textContent=rows.length;
  $('mk-open').textContent=rows.filter(r=>!['contratado','descartado'].includes(r.stage)).length;
  $('mk-due').textContent=rows.filter(r=>r.follow_up_on&&r.follow_up_on<=today&&!['contratado','descartado'].includes(r.stage)).length;
  if(!rows.length)$('mk-list').append(el('p','No hay casos que coincidan. Usa «Nuevo caso de Marketing» para registrar uno.','muted'));
  for(const row of rows){const item=el('article','','item');const heading=el('div','','row wrap');const button=el('button',row.contact_name,'secondary');button.type='button';button.addEventListener('click',()=>safe(async()=>{edit(row);await history(row);}));heading.append(button,el('span',stages[row.stage],'pill'));item.append(heading,el('p',`${row.source}${row.campaign?' · '+row.campaign:''} · Recibido: ${row.received_on}`,'small muted'),el('p',[row.phone,row.email].filter(Boolean).join(' · ')),el('p',row.summary));
   const wa=marketingWhatsAppUrl(row.phone);if(wa){const link=el('a','Abrir WhatsApp ↗');link.href=wa;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';item.append(link);}
   if(row.follow_up_on){const due=row.follow_up_on<=today&&!['contratado','descartado'].includes(row.stage);item.append(el('p',`${due?'Gestión pendiente · ':''}Próxima gestión: ${row.follow_up_on}`,due?'error small':'small muted'));}$('mk-list').append(item);}
 }
 $('mk-new').addEventListener('click',()=>safe(async()=>blank()));
 $('mk-close').addEventListener('click',()=>{$('mk-editor').hidden=true;selected=null;});
 $('mk-refresh').addEventListener('click',()=>safe(load));
 $('mk-search').addEventListener('submit',e=>{e.preventDefault();page=0;safe(load);});
 $('mk-clear').addEventListener('click',()=>{page=0;$('mk-search').reset();safe(load);});
 $('mk-prev').addEventListener('click',()=>{if(page>0){page--;safe(load);}});
 $('mk-next').addEventListener('click',()=>{if(hasNext){page++;safe(load);}});
 $('mk-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{
  if(saving)return;saving=true;$('mk-save').disabled=true;const context=getContext(),before=selected,ticket=epoch;
  try{const row=await context.client.saveMarketing({intakeId:before?.intake_id||null,previousId:before?.id||null,contactName:value('mk-name'),phone:value('mk-phone'),email:value('mk-email'),source:value('mk-source'),campaign:value('mk-campaign'),receivedOn:value('mk-received'),stage:value('mk-stage'),followUpOn:value('mk-followup')||null,summary:value('mk-summary'),note:value('mk-note')});
   if(ticket!==epoch||getContext().client!==context.client||!allowed())return;
   edit(row);page=0;await load();await history(row);notice('Caso de Marketing guardado. Su historial permanece privado.');
  }finally{saving=false;$('mk-save').disabled=false;}
 });});
 return {open:()=>safe(load),reset(){epoch++;page=0;rows=[];selected=null;hasNext=false;$('mk-form').reset();$('mk-search').reset();$('mk-editor').hidden=true;for(const id of ['mk-history','mk-list'])$(id).replaceChildren();for(const id of ['mk-count','mk-open','mk-due'])$(id).textContent='–';}};
}
