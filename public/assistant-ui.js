import {prepareAssistantQuestion,assistantModes,evidenceKinds,evidenceStateLabel,evidenceReviewLabel,assistantIntro,assistantCopyText}from '/case-assistant.mjs';
import {validateOfficialUrl}from '/legal-reference.mjs';
export function mountCaseAssistant({getContext,notice,onOpenArchive,onOpenTasks,onOpenEvents,onOpenTerms,onUseSource}){
 const $=id=>document.getElementById(id),el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=String(text??'');n.className=cls;return n;};
 let epoch=0,page=0,busy=false,packet=null,args=null,source=null,requestQuestion='';
 const allowed=()=>getContext().client?.authenticated&&['abogado','auxiliar','secretaria'].includes(getContext().staff?.role);
 function controls(){for(const n of $('case-assistant').querySelectorAll('input,select,button'))n.disabled=busy;$('as-prev').disabled=busy||!packet||page===0;$('as-next').disabled=busy||!packet||packet.rows.length<=20;$('as-copy').disabled=busy||!packet?.rows.length;$('as-export').disabled=busy||!packet?.rows.length;}
 function clear(){packet=null;args=null;source=null;for(const id of ['as-results','as-source-body','as-source-actions','as-coverage','as-answer','as-interpreted','as-page','as-source-meta'])$(id).replaceChildren();$('as-source').hidden=true;$('as-copy-fallback').hidden=true;$('as-copy-text').value='';controls();}
 async function work(fn){if(busy||!allowed())return;busy=true;const ticket=epoch,client=getContext().client;controls();const check=()=>{if(ticket!==epoch||client!==getContext().client||!allowed())throw Error('Sesión o expediente cambiado');};try{await fn(check);}catch(e){if(ticket===epoch)notice(e.message,true);}finally{if(ticket===epoch){busy=false;controls();}}}
 function sourceArgs(row){return {caseId:args.caseId,kind:row.kind,sourceId:row.source_id};}
 function preview(row){work(async check=>{
  $('as-source').hidden=true;$('as-source-body').replaceChildren();const fresh=await getContext().client.getCaseEvidenceSource(sourceArgs(row));check();source=fresh;
  $('as-source').hidden=false;$('as-source-title').textContent=fresh.title;
  $('as-source-meta').textContent=`${evidenceKinds[fresh.kind]} · ${fresh.locator} · ${evidenceReviewLabel(fresh)} · Registro ${fresh.source_id}${fresh.metadata.sha256?' · SHA-256 '+fresh.metadata.sha256:''}`;
  $('as-source-body').textContent=fresh.body;$('as-source-actions').replaceChildren();
  const action=(label,fn)=>{const b=el('button',label,'secondary');b.type='button';b.addEventListener('click',fn);$('as-source-actions').append(b);};
  const sourceClass=fresh.metadata.classification||({expediente:'administrativo',termino:'administrativo',cita:'trabajo'})[fresh.kind]||'reservado',role=getContext().staff?.role;
  if(onUseSource&&(role==='abogado'||role==='auxiliar'&&['administrativo','trabajo'].includes(sourceClass)||role==='secretaria'&&sourceClass==='administrativo'))action('Preparar escrito con esta fuente',()=>onUseSource(sourceArgs(fresh)));
  if(['documento','texto','texto_importado'].includes(fresh.kind)){
   action('Descargar original verificado',()=>work(async check=>{const result=await getContext().client.downloadEvidenceDocument(sourceArgs(fresh));check();const url=URL.createObjectURL(result.blob),a=el('a');a.href=url;a.download=result.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Original descargado con tamaño y SHA-256 comprobados.');}));
   action('Abrir archivo del expediente',()=>onOpenArchive(args.caseId));
  }else if(fresh.kind==='tarea')action('Abrir tarea',()=>onOpenTasks(fresh.metadata.task_id));
  else if(fresh.kind==='actuacion')action('Abrir actuaciones',()=>onOpenEvents(args.caseId));
  else if(fresh.kind==='termino')action('Abrir términos',()=>onOpenTerms(args.caseId));
  else if(fresh.kind==='faltante')action('Abrir archivo y faltantes',()=>onOpenArchive(args.caseId));
  else if(fresh.kind==='cita'&&fresh.metadata.official_url){
   const link=el('a','Abrir publicación oficial ↗');link.href=validateOfficialUrl(fresh.metadata.official_url,fresh.metadata.authority);link.target='_blank';link.rel='noopener noreferrer';$('as-source-actions').append(link);
  }
 });}
 function render(){
  $('as-results').replaceChildren();$('as-answer').textContent=assistantIntro(packet);
  $('as-interpreted').textContent=`Consulta aplicada: ${assistantModes[packet.mode]} · Palabras: ${packet.query||'sin palabras adicionales'}. Puedes ajustar el tipo de consulta.`;
  const c=packet.counts;$('as-coverage').textContent=`Alcance visible: ${c.documento||0} versiones documentales actuales · ${(c.texto||0)+(c.texto_importado||0)} lotes o textos consultables · ${packet.documents_without_text} ${packet.documents_without_text===1?'archivo sin texto consultable':'archivos sin texto consultable'} · ${c.actuacion||0} actuaciones · ${c.ficha||0} fichas de decisión. No representa la totalidad de actividad judicial externa.`;
  $('as-page').textContent=`Página ${page+1} · ${packet.total_matches} coincidencias visibles · consulta ${new Date(packet.generated_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}`;
  packet.rows.slice(0,20).forEach((r,i)=>{const item=el('article','','assistant-result'),header=el('div','','row wrap'),b=el('button',`[F${page*20+i+1}] ${r.title}`,'secondary');b.type='button';b.addEventListener('click',()=>preview(r));header.append(el('span',evidenceKinds[r.kind],'eyebrow'),el('span',evidenceStateLabel(r.state),'pill'));item.append(header,b,el('p',r.locator,'small muted'),el('p',evidenceReviewLabel(r),'small '+(r.review_state==='desactualizado'?'stale-citation':'muted')),el('p',r.excerpt,'assistant-excerpt'));$('as-results').append(item);});
 }
 async function load(check){
  const id=$('as-case').value;if(!id){clear();$('as-answer').textContent='No hay expedientes visibles para consultar.';return;}
  requestQuestion=$('as-question').value;const prepared=prepareAssistantQuestion(requestQuestion,$('as-mode').value);args={caseId:id,mode:prepared.mode,query:prepared.query,page};
  const result=await getContext().client.queryCaseEvidence(args);check();packet=result;source=null;$('as-source').hidden=true;$('as-source-body').replaceChildren();render();
 }
 $('as-form').addEventListener('submit',e=>{e.preventDefault();page=0;work(load);});
 $('as-case').addEventListener('change',()=>{epoch++;busy=false;page=0;clear();work(load);});
 $('as-prev').addEventListener('click',()=>{if(page>0){page--;work(load);}});$('as-next').addEventListener('click',()=>{if(packet?.rows.length>20){page++;work(load);}});
 async function currentCopy(check){
  const fresh=await getContext().client.queryCaseEvidence(args);check();
  if(JSON.stringify(fresh.rows)!==JSON.stringify(packet.rows)||JSON.stringify(fresh.counts)!==JSON.stringify(packet.counts))throw Error('Los registros cambiaron. Actualiza la consulta antes de copiar o descargar.');
  return assistantCopyText({caseTitle:getContext().cases.find(c=>c.id===args.caseId)?.title||'Expediente',question:requestQuestion,packet:fresh});
 }
 $('as-copy').addEventListener('click',()=>work(async check=>{
  const text=await currentCopy(check);
  try{await navigator.clipboard.writeText(text);check();notice('Consulta y referencias copiadas para revisión.');}
  catch{check();$('as-copy-text').value=text;$('as-copy-fallback').hidden=false;notice('El navegador no permite copiar automáticamente. Copia el texto del cuadro o descarga la consulta.');}
 }));
 $('as-export').addEventListener('click',()=>work(async check=>{
  const text=await currentCopy(check);check();const url=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/plain;charset=utf-8'})),a=el('a');a.href=url;a.download='consulta-expediente-'+packet.today+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Consulta descargada con sus referencias y alcance para revisión.');
 }));
 $('as-close-source').addEventListener('click',()=>{$('as-source').hidden=true;source=null;$('as-source-body').replaceChildren();});
 for(const b of document.querySelectorAll('[data-assistant-mode]'))b.addEventListener('click',()=>{$('as-mode').value=b.dataset.assistantMode;$('as-question').value='';page=0;work(load);});
 return {open(){epoch++;busy=false;page=0;clear();const current=$('as-case').value;$('as-case').replaceChildren(...getContext().cases.map(c=>{const o=el('option',c.title);o.value=c.id;return o;}));if([...$('as-case').options].some(o=>o.value===current))$('as-case').value=current;work(load);},reset(){epoch++;busy=false;page=0;clear();$('as-form').reset();$('as-case').replaceChildren();}};
}
