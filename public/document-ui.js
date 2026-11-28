import {extractDocumentText,readMissingPdfPages} from '/document-ocr.js';
const $=id=>document.getElementById(id),node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;},option=(v,t)=>{const o=node('option',t);o.value=v;return o;};
const classes={administrativo:'Administrativo',trabajo:'Trabajo jurídico',reservado:'Reservado',secreto_profesional:'Secreto profesional'},states={pendiente:'Pendiente',recibido:'Recibido',no_disponible:'No disponible según constancia'};
const latest=(rows,key)=>[...new Map(rows.map(r=>[r[key],r])).values()];
export function mountDocumentFlow({getContext,notice}){
 let versions=[],requests=[],sources=[],selectedRequest=null,busy=false,epoch=0,ocrController=null,registry=null,search=null;
 const writable=cls=>getContext().staff?.role==='abogado'||getContext().staff?.role==='secretaria'&&cls==='administrativo'||getContext().staff?.role==='auxiliar'&&['administrativo','trabajo'].includes(cls);
 function controls(){for(const input of $('document-flow').querySelectorAll('input,select,textarea,button'))input.disabled=busy;$('df-class').disabled=busy||!!$('df-group').value;$('df-request-class').disabled=busy||!!selectedRequest;$('df-request-state').disabled=busy||!selectedRequest;for(const b of $('document-flow').querySelectorAll('[data-write-class]'))b.disabled=busy||!writable(b.dataset.writeClass);$('df-cancel-ocr').hidden=!ocrController;$('df-cancel-ocr').disabled=!ocrController||ocrController.signal.aborted;}
 async function work(fn){if(busy)return;busy=true;const e=epoch;controls();const check=()=>{if(epoch!==e||!getContext().client?.authenticated)throw Error('Sesión terminada');};try{check();await fn(check);}catch(err){if(e===epoch)notice(err.message,true);}finally{if(e===epoch){busy=false;controls();}}}
 const caseId=()=>$('df-case').value;
 function resetSearch(){
  search=null;
  $('df-search-results').replaceChildren();
  $('df-search-status').textContent='';
  $('df-search-pages').hidden=true;
 }
 async function searchDocuments(filters,check){
  const client=getContext().client;
  const rows=await client.searchDocumentContents(filters);
  check();
  search=filters;
  $('df-search-results').replaceChildren();
  for(const row of rows.slice(0,20)){
   const hit=node('article','','item');
   const locator=Number.isSafeInteger(row.page_number)
    ? 'Página '+row.page_number+' de '+row.total_pages
    : row.kind==='version'
    ? 'Versión '+row.revision+' · '+(row.first_page===row.last_page?'Página '+row.first_page:'Páginas '+row.first_page+'–'+row.last_page)+' de '+row.total_pages
    : 'PDF importado · '+row.total_pages+' páginas · fragmento sin página identificada';
   const source=row.kind==='importado'&&row.match_status==='pendiente_cotejo'
    ? 'Identidad del documento pendiente de cotejo.'
    : (['ocr_local','mixto'].includes(row.method)?'Texto con OCR local.':'Texto extraído.')+' Coteja el fragmento con el original.';
   const download=node('button','Descargar original','secondary');
   download.type='button';
   download.onclick=()=>work(async check=>{
    const {blob}=await client.downloadDocumentSearchResult(row);
    check();
    downloadBlob(blob,'original-'+row.id+(blob.type==='text/plain'?'.txt':'.pdf'));
   });
   hit.append(node('h4',row.title),node('p',row.case_title+' · '+locator,'small muted'),
    node('p',row.snippet),node('p',source,'small muted'),download);
   if(Number.isSafeInteger(row.page_number)&&row.page_number>0){
    const preview=node('button','Ver página '+row.page_number);
    preview.type='button';
    preview.onclick=()=>work(async check=>{
     const {blob}=await client.downloadDocumentSearchResult(row);
     check();
     await showPdfPage(blob,row,check);
    });
    const actions=node('div','','row wrap');
    actions.append(preview,download);
    hit.append(actions);
   }
   $('df-search-results').append(hit);
  }
  $('df-search-status').textContent=rows.length?'Página '+(filters.page+1)+' · '+Math.min(rows.length,20)+' coincidencias':'Sin coincidencias en el texto disponible para esta consulta.';
  $('df-search-prev').hidden=filters.page===0;
  $('df-search-next').hidden=rows.length<=20||filters.page===49;
  $('df-search-pages').hidden=$('df-search-prev').hidden&&$('df-search-next').hidden;
 }
 function downloadBlob(blob,filename){
  const url=URL.createObjectURL(blob),link=node('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 async function showPdfPage(blob,row,check){
  if(blob.type!=='application/pdf')throw Error('La vista por página requiere un PDF');
  const pdfjs=await import('/vendor/pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf/pdf.worker.min.mjs';
  const bytes=new Uint8Array(await blob.arrayBuffer());
  check();
  const loading=pdfjs.getDocument({data:bytes,isEvalSupported:false,standardFontDataUrl:'/vendor/pdf/standard_fonts/',wasmUrl:'/vendor/pdf/wasm/',disableFontFace:true});
  const canvas=node('canvas');
  try{
   const pdf=await loading.promise;
   check();
   if(row.page_number>pdf.numPages||row.total_pages!==pdf.numPages)throw Error('La paginación guardada difiere del PDF');
   const page=await pdf.getPage(row.page_number);
   const base=page.getViewport({scale:1});
   const viewport=page.getViewport({scale:Math.min(2,1200/base.width,1800/base.height)});
   canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
   check();
   if($('document-flow').hidden)return;
   canvas.setAttribute('role','img');
   canvas.setAttribute('aria-label','Página '+row.page_number+' de '+row.title);
   $('df-pdf-title').textContent=row.title;
   $('df-pdf-page').textContent='Página '+row.page_number+' de '+pdf.numPages+' · PDF original verificado';
   $('df-pdf-canvas').replaceChildren(canvas);
   $('df-pdf-preview').showModal();
  }finally{await loading.destroy();}
 }
 $('df-pdf-preview').addEventListener('close',()=>{
  for(const id of ['df-pdf-title','df-pdf-page','df-pdf-canvas'])$(id).replaceChildren();
 });
 $('df-search-form').oninput=resetSearch;
 $('df-search-form').onsubmit=event=>{
  event.preventDefault();
  work(check=>searchDocuments({
   query:$('df-search-query').value,caseId:$('df-search-case').value||null,
   phrase:$('df-search-mode').value==='phrase',page:0
  },check));
 };
 $('df-search-prev').onclick=()=>work(check=>searchDocuments({...search,page:search.page-1},check));
 $('df-search-next').onclick=()=>work(check=>searchDocuments({...search,page:search.page+1},check));
 async function imports(id){let all=[];for(let page=0;page<200;page++){const rows=await getContext().client.searchImportedJudgments({caseId:id,page});all.push(...rows.slice(0,50));if(rows.length<=50)return all;}throw Error('Demasiados documentos importados');}
 async function load(check){const id=caseId();if(!id){versions=[];requests=[];sources=[];registry=null;render();return;}const [vv,rr,ff,jj,reg]=await Promise.all([getContext().client.listDocumentVersions(id),getContext().client.listDocumentRequests(id),getContext().client.listDocuments(id),imports(id),getContext().client.getImportedRegistry(id)]);check();versions=vv;requests=rr;sources=[...ff.map(f=>({key:'file:'+f.id,file:f,title:f.title,classification:f.classification})),...jj.map(j=>({key:'judgment:'+j.id,judgment:j,title:j.title,classification:'reservado'}))];registry=reg;render();}
 function fillClasses(id,value){const allowed=Object.entries(classes).filter(([k])=>writable(k));$(id).replaceChildren(...allowed.map(([k,v])=>option(k,v)));if(value&&allowed.some(([k])=>k===value))$(id).value=value;}
 function sourceOptions(value=''){const cls=$('df-class').value;$('df-source').replaceChildren(option('upload','Cargar archivo nuevo'),...sources.filter(s=>s.classification===cls).map(s=>option(s.key,s.title+(s.judgment?' · importado':' · registro existente'))));if([...$('df-source').options].some(o=>o.value===value))$('df-source').value=value;}
 function groupChanged(){const v=latest(versions,'group_id').find(v=>v.group_id===$('df-group').value);fillClasses('df-class',v?.classification);if(v)$('df-title').value=v.title;sourceOptions();controls();}
 function render(){
  $('df-origin-status').textContent=registry?registry.retrieval_note:'Este expediente no tiene un registro de búsqueda importado. Puede registrar sus faltantes a continuación.';
  const group=$('df-group').value,source=$('df-source').value;const heads=latest(versions,'group_id');$('df-group').replaceChildren(option('','Nueva serie documental'),...heads.filter(v=>writable(v.classification)).map(v=>option(v.group_id,v.title+' · versión '+v.revision)));if(heads.some(v=>v.group_id===group&&writable(v.classification)))$('df-group').value=group;
  const selected=heads.find(v=>v.group_id===$('df-group').value);fillClasses('df-class',selected?.classification||$('df-class').value);sourceOptions(source);
  $('df-version-list').replaceChildren();for(const h of heads){const box=node('details');box.append(node('summary',h.title+' · '+classes[h.classification]+' · '+h.revision+' versión(es)'));for(const v of versions.filter(v=>v.group_id===h.group_id)){const a=node('article','','item');a.append(node('h3','Versión '+v.revision+' · '+v.title),node('p',v.origin_note,'small'),node('p',new Date(v.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})+' · Huella: '+v.sha256,'small muted'));
    const download=node('button','Descargar original','secondary');download.type='button';download.onclick=()=>work(async check=>{const data=await getBlob(v);check();const url=URL.createObjectURL(data.blob),link=node('a');link.href=url;link.download=v.file?.object_path.split('/').pop()||'documento-'+v.id+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);notice('Original descargado después de cotejar tamaño y huella.');});
    const text=node('button','Consultar texto guardado','secondary');text.type='button';text.onclick=()=>work(async check=>{const rows=await getContext().client.listDocumentTexts(v.id);check();$('df-text-output').replaceChildren();for(const r of rows){const item=node('details');item.append(node('summary',r.method+' · páginas '+r.first_page+'–'+r.last_page+' de '+r.total_pages+' · sin revisión'),node('pre',r.content_text,'import-text'));$('df-text-output').append(item);}if(!rows.length)$('df-text-output').textContent='Aún no hay texto guardado para esta versión. Puede ejecutar la lectura u OCR.';});a.append(download,text);
    const mime=v.file?.mime_type||'application/pdf';
    if(mime==='application/pdf'||mime==='text/plain'){
     const read=node('button','Leer rango de páginas','secondary');
     read.type='button';read.dataset.writeClass=v.classification;read.onclick=()=>startReading(v,false);a.append(read);
    }
    if(mime==='application/pdf'&&v.id===h.id){
     const readAll=node('button','Leer PDF completo');
     readAll.type='button';readAll.dataset.writeClass=v.classification;readAll.onclick=()=>startReading(v,true);a.append(readAll);
    }
    box.append(a);}$('df-version-list').append(box);}
  if(!heads.length)$('df-version-list').append(node('p','Aún no hay series documentales registradas. Puede cargar un archivo o incorporar uno ya guardado.','muted'));
  $('df-request-list').replaceChildren();for(const h of latest(requests,'request_id')){const box=node('details');box.append(node('summary',h.title+' · '+states[h.state]));for(const r of requests.filter(r=>r.request_id===h.request_id)){const a=node('article','','item');a.append(node('strong','Versión '+r.revision+' · '+states[r.state]),node('p',r.note,'small'),node('p',new Date(r.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'}),'small muted'));if(r.version_id){const v=versions.find(v=>v.id===r.version_id);a.append(node('p','Recibido con: '+(v?v.title+' · versión '+v.revision:'versión documental no accesible'),'small'));}box.append(a);}if(writable(h.classification)){const b=node('button','Actualizar faltante','secondary');b.type='button';b.onclick=()=>{selectedRequest=h;$('df-request-title').value=h.title;fillClasses('df-request-class',h.classification);$('df-request-state').value=h.state;$('df-request-note').value='';requestVersionOptions(h.version_id);controls();$('df-request-form').scrollIntoView({behavior:'smooth'});};box.append(b);}$('df-request-list').append(box);}
  if(!requests.length)$('df-request-list').append(node('p','No hay faltantes manuales registrados. El estado de búsqueda importado se conserva arriba.','muted'));
  requestVersionOptions();controls();
 }
 function requestVersionOptions(value){const current=value??$('df-request-version').value,cls=$('df-request-class').value;$('df-request-version').replaceChildren(option('','Seleccione la versión recibida'),...versions.filter(v=>v.classification===cls).map(v=>option(v.id,v.title+' · versión '+v.revision)));if([...$('df-request-version').options].some(o=>o.value===current))$('df-request-version').value=current;}
 function getBlob(v){return v.file?getContext().client.downloadDocument(v.file):v.judgment?getContext().client.downloadImportedJudgment(v.judgment):Promise.reject(Error('El archivo ya no es accesible'));}
 function startReading(version,wholePdf){
  work(async check=>{
   const controller=new AbortController(),client=getContext().client;
   ocrController=controller;
   controls();
   const onProgress=message=>{check();$('df-progress').textContent=message;};
   try{
    onProgress('Descargando y verificando el original…');
    const {blob}=await getBlob(version);
    check();
    const options={signal:controller.signal,onProgress};
    const onBatch=async parsed=>{
     onProgress('Guardando páginas '+parsed.firstPage+'–'+parsed.lastPage+' de '+parsed.totalPages+'…');
     await client.saveDocumentText({versionId:version.id,sha256:version.sha256,...parsed});
     check();
    };
    if(wholePdf){
     onProgress('Comprobando las páginas ya guardadas…');
     const ranges=await client.listDocumentTextRanges(version.id,version.sha256);
     check();
     const result=await readMissingPdfPages(blob,{...options,ranges,onBatch});
     check();
     const summary='Páginas cubiertas por lotes guardados: '+(result.existingPages+result.savedPages)+' de '+result.totalPages+'.';
     const detail=result.unreadablePages?' '+result.unreadablePages+' páginas quedaron en lotes sin texto legible.':'';
     $('df-text-output').replaceChildren(node('p',summary+detail+' El texto extraído requiere cotejo con el original.','small'));
     notice(result.savedPages?'Lectura guardada y disponible en el buscador.':result.unreadablePages?'La lectura terminó con páginas sin texto legible.':'El PDF ya tiene lotes guardados para todas sus páginas.');
    }else{
     const parsed=await extractDocumentText(blob,{...options,firstPage:Number($('df-page-first').value),lastPage:Number($('df-page-last').value),forceOCR:$('df-force-ocr').checked});
     if(controller.signal.aborted)throw Error('Lectura cancelada');
     await onBatch(parsed);
     $('df-text-output').replaceChildren(node('p',parsed.method+' · páginas '+parsed.firstPage+'–'+parsed.lastPage+' de '+parsed.totalPages+' · pendiente de revisión','small muted'),node('pre',parsed.text,'import-text'));
     notice('Texto guardado en Supabase para esta versión. Coteja el contenido con el PDF.');
    }
   }catch(error){
    check();
    if(controller.signal.aborted)notice('Lectura detenida. Los lotes guardados se conservan.');
    else if(wholePdf)throw Error(error.message+' Los lotes guardados se conservan.');
    else throw error;
   }finally{
    if(ocrController===controller){ocrController=null;$('df-progress').textContent='';}
   }
  });
 }
 function clearRequest(){selectedRequest=null;$('df-request-form').reset();fillClasses('df-request-class');requestVersionOptions();controls();}
 $('df-case').onchange=()=>work(async check=>{$('df-version-form').reset();$('df-text-output').replaceChildren();clearRequest();await load(check);});$('df-refresh').onclick=()=>work(load);$('df-group').onchange=groupChanged;$('df-class').onchange=()=>sourceOptions();$('df-request-class').onchange=()=>requestVersionOptions();$('df-request-new').onclick=clearRequest;
 $('df-version-form').onsubmit=e=>{e.preventDefault();work(async check=>{const c=getContext().client,group=latest(versions,'group_id').find(v=>v.group_id===$('df-group').value),classification=$('df-class').value;let selected=sources.find(s=>s.key===$('df-source').value);
   if(!selected){const file=$('df-upload').files[0];try{const uploaded=await c.uploadDocument({firmId:getContext().staff.firm_id,caseId:caseId(),title:$('df-title').value,classification,file});check();selected={key:'file:'+uploaded.id,file:uploaded.metadata,title:$('df-title').value,classification};sources.push(selected);sourceOptions(selected.key);}catch(err){if(err.document){check();selected={key:'file:'+err.document.id,file:err.document,title:err.document.title,classification};sources.push(selected);sourceOptions(selected.key);}throw err;}}
   await (selected.file?c.downloadDocument(selected.file):c.downloadImportedJudgment(selected.judgment));check();const registered=await c.registerDocumentVersion({groupId:group?.group_id??null,previousId:group?.id??null,caseId:caseId(),classification,title:$('df-title').value,originNote:$('df-origin-note').value,fileId:selected.file?.id??null,judgmentId:selected.judgment?.id??null});check();$('df-upload').value='';await load(check);$('df-group').value=registered.group_id;groupChanged();$('df-origin-note').value='';notice('Versión registrada con el original y su procedencia. Las anteriores permanecen disponibles.');});};
 $('df-retry').onclick=()=>work(async check=>{const source=sources.find(s=>s.key===$('df-source').value);if(!source?.file)throw Error('Seleccione un registro existente y el mismo archivo para reintentar');await getContext().client.retryDocumentUpload({document:source.file,file:$('df-upload').files[0]});check();notice('Carga recuperada y cotejada. Ahora puede registrar la versión sin volver a cargar el archivo.');});
 $('df-request-form').onsubmit=e=>{e.preventDefault();work(async check=>{await getContext().client.saveDocumentRequest({requestId:selectedRequest?.request_id??null,previousId:selectedRequest?.id??null,caseId:caseId(),classification:$('df-request-class').value,title:$('df-request-title').value,state:selectedRequest?$('df-request-state').value:'pendiente',versionId:selectedRequest&&$('df-request-state').value==='recibido'?$('df-request-version').value||null:null,note:$('df-request-note').value});check();clearRequest();await load(check);notice('Constancia del faltante guardada; se conserva su historial.');});};
 $('df-cancel-ocr').onclick=()=>{
  ocrController?.abort();
  $('df-progress').textContent='Deteniendo la lectura…';
  controls();
 };
 return {openCase(id){if(busy){notice('Termina o cancela la lectura documental antes de cambiar de expediente.',true);return false;}this.open(id);return true;},open(targetCase=null){work(async check=>{const current=targetCase||caseId();
   const searchCase=$('df-search-case').value,available=getContext().cases||[];
   $('df-search-case').replaceChildren(option('','Todos los expedientes accesibles'),...available.map(c=>option(c.id,c.title)));
   if(available.some(c=>c.id===searchCase))$('df-search-case').value=searchCase;
   resetSearch();$('df-case').replaceChildren(...(getContext().cases||[]).map(c=>option(c.id,c.title)));if([...$('df-case').options].some(o=>o.value===current))$('df-case').value=current;fillClasses('df-class');fillClasses('df-request-class');$('df-request-state').querySelector('[value=no_disponible]').hidden=getContext().staff?.role!=='abogado';await load(check);});},reset(){epoch++;ocrController?.abort();ocrController=null;busy=false;versions=[];requests=[];sources=[];selectedRequest=null;registry=null;$('df-version-form').reset();$('df-request-form').reset();$('df-search-form').reset();$('df-search-case').replaceChildren();resetSearch();$('df-pdf-preview').close();for(const id of ['df-case','df-group','df-source','df-version-list','df-request-list','df-text-output'])$(id).replaceChildren();$('df-origin-status').textContent='';$('df-progress').textContent='';controls();}};
}
