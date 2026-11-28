import{draftStages,draftClasses,draftTemplates,draftTemplate,nextReferenceLabel,draftReferenceRequests,missingDraftCitations,compareDraftText,draftExportText,draftExportDocx,draftExportFilename}from'/writing-workshop.mjs';
import{evidenceKinds,evidenceReviewLabel}from'/case-assistant.mjs';
import{todayBogota}from'/deadline-board.mjs';
export function mountWritingWorkshop({getContext,notice}){
 const $=id=>document.getElementById(id),el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=String(text??'');n.className=cls;return n;},option=(id,text)=>{const o=el('option',text);o.value=id;return o;};
 let epoch=0,busy=false,page=0,more=false,sourcePage=0,sourceMore=false,current=null,history=[],refs=[],checks=[],dirty=false,canWrite=false,canReview=false,currentCase='';
 const allowed=()=>getContext().client?.authenticated&&['abogado','auxiliar','secretaria'].includes(getContext().staff?.role);
 const writable=cls=>getContext().staff?.role==='abogado'||getContext().staff?.role==='auxiliar'&&['administrativo','trabajo'].includes(cls)||getContext().staff?.role==='secretaria'&&cls==='administrativo';
 const classRank=cls=>['administrativo','trabajo','reservado','secreto_profesional'].indexOf(cls);
 const classOf=s=>s.metadata?.classification||({expediente:'administrativo',termino:'administrativo',cita:'trabajo'})[s.kind]||'reservado';
 const stamp=iso=>new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota'});
 function controls(){
  for(const n of $('writing-workshop').querySelectorAll('input,select,textarea,button'))n.disabled=busy;
  for(const id of ['ww-title','ww-body','ww-note'])$(id).disabled=busy||!canWrite;
  $('ww-class').disabled=busy||!!current||!canWrite;$('ww-template').disabled=busy||!!current||!canWrite;
  $('ww-save').disabled=busy||!canWrite||!currentCase;$('ww-new').disabled=busy||!currentCase||!Object.keys(draftClasses).some(writable);
  $('ww-submit').disabled=busy||!current||!canWrite||dirty||!['borrador','observado'].includes(current.stage);
  $('ww-review-box').hidden=!canReview||!current||!['en_revision','aprobado'].includes(current.stage);
  $('ww-approve').disabled=busy||!current||current.stage!=='en_revision'||dirty||checks.some(c=>!c.ok)||!refs.length||missingDraftCitations($('ww-body').value,refs).length>0||/\[COMPLETAR[^\]]*\]/i.test($('ww-body').value)||!$('ww-review-confirm').checked||$('ww-review-note').value.trim().length<15;
  $('ww-return').disabled=busy||!current||!['en_revision','aprobado'].includes(current.stage)||dirty||$('ww-review-note').value.trim().length<15;
  $('ww-prev').disabled=busy||page===0;$('ww-next').disabled=busy||!more;$('ww-source-prev').disabled=busy||sourcePage===0;$('ww-source-next').disabled=busy||!sourceMore;
  $('ww-export').disabled=busy||!current||dirty;
  $('ww-export-mode').querySelector('[value=aprobado]').disabled=!current||current.stage!=='aprobado'||checks.some(c=>!c.ok);
  if($('ww-export-mode').selectedOptions[0]?.disabled)$('ww-export-mode').value='borrador';
  for(const n of $('ww-source-results').querySelectorAll('button'))n.disabled=busy||!canWrite;
  for(const n of $('ww-refs').querySelectorAll('textarea,button[data-write]'))n.disabled=busy||!canWrite;
 }
 async function work(fn){if(busy||!allowed())return;busy=true;const ticket=epoch,client=getContext().client;controls();const check=()=>{if(ticket!==epoch||client!==getContext().client||!allowed())throw Error('Sesión o expediente cambiado');};try{await fn(check);}catch(e){if(ticket===epoch)notice(e.message,true);}finally{if(ticket===epoch){busy=false;controls();}}}
 function guardChanges(){if(!dirty)return true;notice('Guarda el borrador o usa «Descartar cambios» antes de abrir otro escrito.',true);return false;}
 function changed(){dirty=true;$('ww-dirty').textContent='Cambios sin guardar. Se guardarán como una nueva versión de borrador.';updateReadiness();controls();}
 function updateReadiness(){const missing=missingDraftCitations($('ww-body').value,refs),placeholders=($('ww-body').value.match(/\[COMPLETAR[^\]]*\]/gi)||[]).length;$('ww-readiness').textContent=`${placeholders} campos por completar · ${refs.length} fuentes vinculadas${missing.length?' · Referencias sin fuente: '+missing.join(', '):''}. La aprobación exige el cotejo expreso del abogado.`;}
 function emptyEditor(){
  sourcePage=0;sourceMore=false;$('ww-source-results').replaceChildren();$('ww-source-page').textContent='';$('ww-source-query').value='';
  current=null;history=[];refs=[];checks=[];canReview=getContext().staff?.role==='abogado';canWrite=writable($('ww-class').value);dirty=false;
  $('ww-edit-form').reset();$('ww-review-note').value='';$('ww-review-confirm').checked=false;$('ww-export-mode').value='borrador';$('ww-preview').hidden=true;$('ww-preview-body').replaceChildren();
  $('ww-class').replaceChildren(...Object.entries(draftClasses).filter(([key])=>writable(key)).map(([key,name])=>option(key,name)));
  if([...$('ww-class').options].some(o=>o.value==='trabajo'))$('ww-class').value='trabajo';canWrite=writable($('ww-class').value);
  $('ww-compare-version').replaceChildren();$('ww-old-body').value='';$('ww-current-body').value='';$('ww-compare-summary').textContent='';$('ww-history-meta').textContent='';$('ww-stage').textContent='Nuevo escrito';$('ww-dirty').textContent='';const initial=draftTemplate($('ww-template').value,{caseTitle:getContext().cases.find(c=>c.id===currentCase)?.title||'',day:todayBogota()});$('ww-title').value=initial.title;$('ww-body').value=initial.body;renderRefs();
 }
 function create(){const key=$('ww-template').value;emptyEditor();$('ww-template').value=key;const template=draftTemplate(key,{caseTitle:getContext().cases.find(c=>c.id===currentCase)?.title||'',day:todayBogota()});$('ww-title').value=template.title;$('ww-body').value=template.body;changed();}
 function renderRefs(){
  $('ww-refs').replaceChildren();
  if(!refs.length)$('ww-refs').append(el('p','Vincula fuentes del expediente para respaldar el escrito. Sus referencias se conservarán entre versiones.','muted'));
  refs.forEach((r,index)=>{
   const card=el('article','','item'),head=el('div','','row wrap');head.append(el('strong',`[${r.label}] ${r.title||r.source_id}`));const open=el('button','Consultar fuente','secondary');open.type='button';open.addEventListener('click',()=>work(async check=>{const source=await getContext().client.getCaseEvidenceSource({caseId:currentCase,kind:r.kind,sourceId:r.source_id});check();showSource(source);}));head.append(open);card.append(head,el('p',r.locator||'','small muted'));
   const status=checks.find(c=>c.kind===r.kind&&c.source_id===r.source_id);card.append(el('p',status&&!status.ok?status.reason:evidenceReviewLabel(r),'small '+(status&&!status.ok?'stale-citation':'muted')));
   const label=el('label','Fragmento vinculado — debe coincidir con la fuente guardada'),input=el('textarea');input.value=r.quote||'';input.maxLength=3000;input.rows=4;input.setAttribute('aria-label','Fragmento de '+r.label);input.addEventListener('input',()=>{refs[index].quote=input.value;changed();});card.append(label,input);
   const remove=el('button','Retirar '+r.label,'secondary');remove.type='button';remove.dataset.write='true';remove.addEventListener('click',()=>{refs.splice(index,1);checks=checks.filter(c=>c.kind!==r.kind||c.source_id!==r.source_id);renderRefs();changed();});card.append(remove);$('ww-refs').append(card);
  });updateReadiness();controls();
 }
 function showSource(source){$('ww-preview').hidden=false;$('ww-preview-title').textContent=source.title;$('ww-preview-meta').textContent=source.locator+' · '+evidenceReviewLabel(source);$('ww-preview-body').textContent=source.body;}
 async function attach(source,check){
  if(!canWrite)throw Error('No tienes permiso para editar este escrito');
  if(refs.length>=20)throw Error('Un escrito admite hasta veinte fuentes');
  if(refs.some(r=>r.kind===source.kind&&r.source_id===source.source_id))throw Error('Esta fuente ya está vinculada');
  const sourceClass=classOf(source),draftClass=$('ww-class').value;
  if(classRank(sourceClass)>classRank(draftClass)){
   if(current||!writable(sourceClass))throw Error('La fuente tiene una reserva superior. Crea un escrito nuevo con la reserva adecuada.');
   $('ww-class').value=sourceClass;
  }
  check();const prior=history.flatMap(v=>v.source_refs||[]),same=prior.find(r=>r.kind===source.kind&&r.source_id===source.source_id);
  refs.push({...source,label:same?.label||nextReferenceLabel([...prior,...refs]),quote:source.body.slice(0,1800)});renderRefs();changed();
 }
 async function list(check){
  if(!currentCase){$('ww-list').replaceChildren(el('p','No hay expedientes visibles.','muted'));return;}
  $('ww-list').replaceChildren();const rows=await getContext().client.listDrafts({caseId:currentCase,stage:$('ww-stage-filter').value||null,query:$('ww-query').value.trim(),page});check();more=rows.length>20;$('ww-list').replaceChildren();
  rows.slice(0,20).forEach(row=>{const card=el('article','','item'),b=el('button',row.title,'secondary');b.type='button';b.addEventListener('click',()=>{if(guardChanges())work(check=>openDraft(row.draft_id,check));});card.append(b,el('p',`${draftStages[row.stage]} · Versión ${row.revision} · ${draftClasses[row.classification]} · ${stamp(row.created_at)}`,'small muted'));$('ww-list').append(card);});
  if(!rows.length)$('ww-list').append(el('p','No hay escritos que coincidan con los filtros.','muted'));$('ww-page').textContent=`Página ${page+1} · ${Math.min(rows.length,20)} escritos`;
 }
 async function openDraft(id,check){
  const [detail,versions]=await Promise.all([getContext().client.getDraft(id),getContext().client.listDraftHistory(id)]);check();
  if(detail.version.case_id!==currentCase)throw Error('El escrito corresponde a otro expediente');
  current=detail.version;history=versions;refs=structuredClone(current.source_refs);checks=detail.source_checks;canWrite=detail.can_write===true;canReview=detail.can_review===true;dirty=false;
  $('ww-class').replaceChildren(...Object.entries(draftClasses).map(([key,name])=>option(key,name)));$('ww-class').value=current.classification;$('ww-template').value=current.template_key;$('ww-title').value=current.title;$('ww-body').value=current.body;$('ww-note').value='';$('ww-review-note').value='';$('ww-review-confirm').checked=false;
  $('ww-stage').textContent=`${draftStages[current.stage]} · Versión ${current.revision} · ${stamp(current.created_at)}`;$('ww-dirty').textContent='';$('ww-preview').hidden=true;$('ww-preview-body').replaceChildren();
  $('ww-compare-version').replaceChildren(...history.map(v=>option(v.id,`Versión ${v.revision} · ${draftStages[v.stage]} · ${stamp(v.created_at)}`)));if(history.length>1)$('ww-compare-version').value=history[1].id;renderRefs();compare();
 }
 function compare(){const old=history.find(v=>v.id===$('ww-compare-version').value);if(!old)return;const diff=compareDraftText(old.body,$('ww-body').value);$('ww-old-body').value=old.body;$('ww-current-body').value=$('ww-body').value;$('ww-compare-summary').textContent=diff.changed?`${diff.removed.length} líneas en el tramo anterior y ${diff.added.length} en el actual; se conservan ${diff.unchangedPrefix} líneas iniciales y ${diff.unchangedSuffix} finales.`:'El contenido de texto coincide con la versión seleccionada.';$('ww-history-meta').textContent=`Registro histórico: ${draftStages[old.stage]} · Constancia: ${old.change_note}${old.review_note?' · Revisión: '+old.review_note:''} · Fuentes: ${(old.source_refs||[]).map(r=>'['+r.label+'] '+r.title).join('; ')||'Ninguna'}. La aprobación histórica no acredita vigencia de la versión actual.`;}
 async function save(stage,check){
  if(!canWrite)throw Error('No tienes permiso para editar este escrito');
  const note=stage==='borrador'?$('ww-note').value:stage==='en_revision'?'Se envía esta versión al abogado para revisión.':stage==='aprobado'?'El abogado registra la aprobación de esta versión.':'El abogado devuelve esta versión con observaciones.';
  const row=await getContext().client.saveDraft({draftId:current?.draft_id||null,previousId:current?.id||null,caseId:currentCase,classification:$('ww-class').value,templateKey:$('ww-template').value,title:$('ww-title').value,body:$('ww-body').value,sourceRefs:draftReferenceRequests(refs),stage,note,reviewNote:['aprobado','observado'].includes(stage)?$('ww-review-note').value:null,reviewConfirmed:stage==='aprobado'&&$('ww-review-confirm').checked});check();dirty=false;await openDraft(row.draft_id,check);page=0;await list(check);notice('Versión guardada: '+draftStages[row.stage]+'. El historial permanece conservado.');
 }
 async function sources(check){if(!currentCase)return;$('ww-source-results').replaceChildren();const result=await getContext().client.queryCaseEvidence({caseId:currentCase,mode:'buscar',query:$('ww-source-query').value.trim(),page:sourcePage});check();sourceMore=result.rows.length>20;$('ww-source-results').replaceChildren();result.rows.slice(0,20).forEach(r=>{const item=el('article','','item'),head=el('div','','row wrap'),b=el('button','Vincular fuente','secondary');b.type='button';b.disabled=!canWrite;b.addEventListener('click',()=>work(async check=>{const source=await getContext().client.getCaseEvidenceSource({caseId:currentCase,kind:r.kind,sourceId:r.source_id});check();await attach(source,check);}));head.append(el('strong',r.title),b);item.append(head,el('p',`${evidenceKinds[r.kind]} · ${r.locator}`,'small muted'),el('p',r.excerpt,'small'));$('ww-source-results').append(item);});$('ww-source-page').textContent=`Página ${sourcePage+1} · ${result.total_matches} coincidencias visibles`;if(!result.rows.length)$('ww-source-results').append(el('p','No hay fuentes visibles que coincidan.','muted'));}
 $('ww-edit-form').addEventListener('submit',e=>{e.preventDefault();work(check=>save('borrador',check));});
 $('ww-title').addEventListener('input',changed);$('ww-body').addEventListener('input',()=>{changed();compare();});$('ww-class').addEventListener('change',changed);
 $('ww-template').addEventListener('change',()=>{if(!current&&!dirty)create();});
 $('ww-new').addEventListener('click',()=>{if(guardChanges())create();});
 $('ww-discard').addEventListener('click',()=>work(async check=>{dirty=false;if(current)await openDraft(current.draft_id,check);else emptyEditor();notice('Se descartaron los cambios que no se habían guardado.');}));
 $('ww-refresh').addEventListener('click',()=>{if(guardChanges())work(async check=>{await list(check);if(current)await openDraft(current.draft_id,check);});});
 $('ww-case').addEventListener('change',()=>{if(!guardChanges()){$('ww-case').value=currentCase;return;}epoch++;busy=false;currentCase=$('ww-case').value;page=0;sourcePage=0;emptyEditor();$('ww-source-results').replaceChildren();work(list);});
 $('ww-list-form').addEventListener('submit',e=>{e.preventDefault();page=0;work(list);});$('ww-prev').addEventListener('click',()=>{if(page>0){page--;work(list);}});$('ww-next').addEventListener('click',()=>{if(more){page++;work(list);}});
 $('ww-source-form').addEventListener('submit',e=>{e.preventDefault();sourcePage=0;work(sources);});$('ww-source-prev').addEventListener('click',()=>{if(sourcePage>0){sourcePage--;work(sources);}});$('ww-source-next').addEventListener('click',()=>{if(sourceMore){sourcePage++;work(sources);}});
 $('ww-submit').addEventListener('click',()=>work(check=>save('en_revision',check)));$('ww-approve').addEventListener('click',()=>work(check=>save('aprobado',check)));$('ww-return').addEventListener('click',()=>work(check=>save('observado',check)));
 $('ww-review-note').addEventListener('input',controls);$('ww-review-confirm').addEventListener('change',controls);
 $('ww-compare-version').addEventListener('change',compare);$('ww-close-preview').addEventListener('click',()=>{$('ww-preview').hidden=true;$('ww-preview-body').replaceChildren();});
 $('ww-export').addEventListener('click',()=>work(async check=>{if(!current||dirty)throw Error('Guarda y actualiza la versión antes de exportar');const payload=await getContext().client.exportDraft({versionId:current.id,approved:$('ww-export-mode').value==='aprobado'});check();const format=$('ww-export-format').value,data=format==='docx'?draftExportDocx(payload):'\uFEFF'+draftExportText(payload),blob=new Blob([data],{type:format==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=draftExportFilename(payload,format);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice(payload.approved_export?'Versión con revisión registrada exportada. Las modificaciones externas requieren nueva revisión.':'Borrador exportado con aviso de revisión pendiente.');}));
 return{open(){if(dirty)return;epoch++;busy=false;const previous=currentCase;$('ww-case').replaceChildren(...getContext().cases.map(c=>option(c.id,c.title)));if([...$('ww-case').options].some(o=>o.value===previous))$('ww-case').value=previous;currentCase=$('ww-case').value;emptyEditor();work(list);},fromSource(sourceArgs){if(!guardChanges())return false;epoch++;busy=false;$('ww-case').replaceChildren(...getContext().cases.map(c=>option(c.id,c.title)));currentCase=sourceArgs.caseId;$('ww-case').value=currentCase;page=0;create();work(async check=>{await list(check);const source=await getContext().client.getCaseEvidenceSource(sourceArgs);check();await attach(source,check);notice('Fuente preparada en un nuevo borrador. Completa el texto y guarda la versión.');});return true;},reset(){epoch++;busy=false;dirty=false;currentCase='';emptyEditor();for(const id of ['ww-case','ww-list','ww-source-results'])$(id).replaceChildren();$('ww-list-form').reset();$('ww-source-form').reset();page=0;more=false;sourcePage=0;sourceMore=false;controls();}};
}
