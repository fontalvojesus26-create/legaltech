import {authorityNames,validateOfficialUrl,citationText,isCitationCurrent} from '/legal-reference.mjs';
const $=id=>document.getElementById(id);
const node=(tag,text,cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const fields={kind:'legal-kind',authority:'legal-authority',title:'legal-title',identifier:'legal-identifier',docket:'legal-docket',decision_date:'legal-date',topics:'legal-topics',summary:'legal-summary',official_url:'legal-url',locator:'legal-locator',excerpt:'legal-text'};
const statusNames={pendiente:'Pendiente de revisión',revisada:'Revisada por abogado',observada:'Con observaciones'};
export function mountLegalLibrary({getContext,notice}){
 let selected=null,page=0,hasNext=false,loaded=false,busy=false;
 const root=$('legal-library');
 function permissions(){
  const {staff,cases}=getContext(),lawyer=staff?.role==='abogado';
  $('legal-new').hidden=!lawyer;$('legal-editor').hidden=!lawyer;$('legal-review-form').hidden=!lawyer||!selected;
  $('legal-link').hidden=!lawyer;
  for(const b of root.querySelectorAll('button'))b.disabled=busy;
  $('legal-prev').disabled=busy||page===0;$('legal-next').disabled=busy||!hasNext;
  $('legal-link').disabled=busy||!selected||selected.status!=='revisada'||!selected.excerpt||!cases?.length;
 }
 async function work(fn){if(busy)return;busy=true;permissions();try{if(!getContext().client?.authenticated)throw Error('Inicie sesión para abrir la biblioteca');await fn();}catch(e){notice(e.message,true);}finally{busy=false;permissions();}}
 function fillEditor(source){for(const [key,id]of Object.entries(fields))$(id).value=source?.[key]??(key==='kind'?'sentencia':key==='authority'?'corte_constitucional':'');$('legal-edit-state').textContent=source?'Editando revisión '+source.revision+'. Cualquier cambio de contenido invalida la aprobación.':'Nueva ficha, pendiente de revisión.';}
 function clearSelection(){selected=null;$('legal-detail').hidden=true;$('legal-citation').value='';$('legal-citation-box').hidden=true;$('legal-review-form').reset();fillEditor(null);$('legal-editor').open=false;}
 async function search(){
  const rows=await getContext().client.listLegalSources({q:$('legal-query').value.trim(),authority:$('legal-authority-filter').value,status:$('legal-status-filter').value,page});
  hasNext=rows.length>50;const list=rows.slice(0,50);$('legal-results').replaceChildren();
  $('legal-search-status').textContent=list.length?list.length+' fichas en esta página. La búsqueda consulta palabras completas y frases registradas.':'No hay fichas que coincidan. Pruebe otras palabras o quite los filtros.';
  for(const s of list){
   const item=node('article','','item legal-result');const head=node('div','','row wrap');head.append(node('strong',s.identifier),node('span',statusNames[s.status],'pill '+(s.status==='revisada'?'validated':'pending')));item.append(head,node('h3',s.title),node('p',authorityNames[s.authority]+' · '+(s.decision_date||'Fecha no registrada')+' · revisión '+s.revision,'small muted'),node('p',s.summary,'small'));
   const b=node('button','Ver ficha','secondary');b.type='button';b.addEventListener('click',()=>work(()=>select(s.id)));item.append(b);$('legal-results').append(item);
  }
  $('legal-page').textContent='Página '+(page+1);loaded=true;
 }
 async function select(id){
  const s=await getContext().client.getLegalSource(id);selected=s;fillEditor(s);
  $('legal-detail').hidden=false;$('legal-detail-title').textContent=s.identifier+' · '+s.title;
  $('legal-detail-meta').textContent=authorityNames[s.authority]+' · '+statusNames[s.status]+' · revisión '+s.revision;
  $('legal-detail-summary').textContent=s.summary;$('legal-official').href=validateOfficialUrl(s.official_url,s.authority);
  $('legal-excerpt').textContent=s.excerpt?(s.locator+'\n\n'+s.excerpt):'Sin fragmento registrado. Añada un texto con localizador antes de preparar una cita.';
  $('legal-detail-note').textContent=s.reviewed_at?'Constancia del abogado ('+new Date(s.reviewed_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})+'): '+s.review_note:'Pendiente de cotejo humano. Un dominio institucional no acredita por sí solo el contenido, la vigencia ni la pertinencia de esta ficha.';
  $('legal-review-form').reset();$('legal-citation').value='';$('legal-citation-box').hidden=true;
  if(s.status==='revisada'&&s.excerpt&&s.locator){$('legal-citation').value=citationText(s);$('legal-citation-box').hidden=false;}
  permissions();
 }
 async function renderLinks(){
  const id=$('legal-case').value;$('legal-case-citations').replaceChildren();if(!id)return;
  const refs=await getContext().client.listCaseCitations(id);
  if(!refs.length)$('legal-case-citations').append(node('p','Aún no hay citas vinculadas a este expediente.','small muted'));
  if(refs.length===100)$('legal-case-citations').append(node('p','Se muestran las 100 vinculaciones más recientes.','small muted'));
  for(const r of refs){const current=isCitationCurrent(r,r.source),s=r.citation_snapshot;const item=node('article','','item');item.append(node('strong',s.identifier+' · revisión vinculada '+r.source_revision),node('p',current?'Coincide con la ficha revisada actual.':'REQUIERE REVISIÓN: la ficha cambió, fue observada o ya no está disponible. No reutilice esta cita sin cotejar.','small '+(current?'muted':'stale-citation')));const detail=node('details','');detail.append(node('summary','Ver versión conservada'),node('pre',s.locator+'\n'+s.excerpt,'source-preview'));item.append(detail);const b=node('button','Abrir ficha actual','secondary');b.type='button';b.addEventListener('click',()=>work(()=>select(r.source_id)));item.append(b);$('legal-case-citations').append(item);}
 }
 function refreshCases(){const previous=$('legal-case').value;$('legal-case').replaceChildren();for(const c of getContext().cases||[]){const o=node('option',c.title);o.value=c.id;$('legal-case').append(o);}if([...$('legal-case').options].some(o=>o.value===previous))$('legal-case').value=previous;permissions();}
 $('legal-search-form').addEventListener('submit',e=>{e.preventDefault();work(async()=>{page=0;await search();});});
 $('legal-clear').addEventListener('click',()=>work(async()=>{$('legal-search-form').reset();page=0;await search();}));
 $('legal-prev').addEventListener('click',()=>work(async()=>{if(page>0)page--;await search();}));
 $('legal-next').addEventListener('click',()=>work(async()=>{if(hasNext)page++;await search();}));
 $('legal-new').addEventListener('click',()=>{clearSelection();$('legal-editor').open=true;permissions();$('legal-title').focus();});
 $('legal-edit-cancel').addEventListener('click',()=>{fillEditor(selected);$('legal-editor').open=false;});
 $('legal-source-form').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  const data=Object.fromEntries(Object.entries(fields).map(([key,id])=>[key,$(id).value.trim()]));
  const source=await getContext().client.saveLegalSource({id:selected?.id,revision:selected?.revision,firmId:getContext().staff.firm_id,fields:data});
  await search();await select(source.id);await renderLinks();$('legal-editor').open=false;notice('Ficha guardada. Queda pendiente de revisión del abogado.');
 });});
 $('legal-review-form').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  if(!selected||!$('legal-review-confirm').checked)throw Error('Confirme el cotejo de la ficha');
  await getContext().client.reviewLegalSource({id:selected.id,revision:selected.revision,status:$('legal-review-status').value,note:$('legal-review-note').value});
  await select(selected.id);await search();await renderLinks();notice('Revisión personal registrada. Verifique la pertinencia de cada uso.');
 });});
 $('legal-case').addEventListener('change',()=>work(renderLinks));
 $('legal-link').addEventListener('click',()=>work(async()=>{
  if(!selected)throw Error('Abra primero la ficha que desea vincular');
  await getContext().client.linkLegalCitation({caseId:$('legal-case').value,sourceId:selected.id,revision:selected.revision});await renderLinks();notice('Cita vinculada con una copia de la revisión exacta.');
 }));
 $('legal-copy').addEventListener('click',async()=>{
  let text;try{const current=await getContext().client.getLegalSource(selected.id);if(current.revision!==selected.revision||current.status!=='revisada')throw Error('La ficha cambió. Vuelva a abrirla antes de copiar');text=citationText(current);$('legal-citation').value=text;}
  catch(e){$('legal-citation').value='';$('legal-citation-box').hidden=true;notice(e.message,true);return;}
  try{await navigator.clipboard.writeText(text);notice('Cita copiada. Revise vigencia y pertinencia antes de usarla.');}catch{notice('El navegador no permitió copiar. Seleccione el texto de la cita manualmente.',true);}
 });
 return {
  refreshCases,
  open(){return work(async()=>{refreshCases();if(!loaded)await search();else if(selected)await select(selected.id);await renderLinks();});},
  reset(){clearSelection();loaded=false;page=0;hasNext=false;$('legal-results').replaceChildren();$('legal-case-citations').replaceChildren();$('legal-query').value='';$('legal-search-form').reset();}
 };
}
