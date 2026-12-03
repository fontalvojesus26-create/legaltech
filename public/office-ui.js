const types={
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':{name:'Word',extension:'.docx'},
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':{name:'Excel',extension:'.xlsx'},
 'application/vnd.openxmlformats-officedocument.presentationml.presentation':{name:'PowerPoint',extension:'.pptx'}
};
const classes={administrativo:'Administrativo',trabajo:'Trabajo jurídico',reservado:'Reservado',secreto_profesional:'Secreto profesional'};
const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const option=(value,text)=>Object.assign(node('option',text),{value});
const stamp=value=>new Date(value).toLocaleString('es-CO',{timeZone:'America/Bogota'});

export function mountOfficeWorkspace({getContext,notice}){
 let rows=[],selected=null,pending=null,busy=false,epoch=0;
 const allowed=()=>getContext().client?.authenticated&&['abogado','auxiliar','secretaria'].includes(getContext().staff?.role);
 const writable=cls=>getContext().staff?.role==='abogado'||getContext().staff?.role==='secretaria'&&cls==='administrativo'
  ||getContext().staff?.role==='auxiliar'&&['administrativo','trabajo'].includes(cls);
 const heads=()=>rows.filter(row=>!rows.some(other=>other.group_id===row.group_id&&other.revision>row.revision));
 function controls(){
  for(const control of $('office-panel').querySelectorAll('input,select,textarea,button'))control.disabled=busy;
  for(const control of $('office-form').querySelectorAll('input,select,textarea'))control.disabled=busy||Boolean(pending);
  $('office-class').disabled=busy||Boolean(pending)||Boolean(selected);
  $('office-submit').disabled=busy||!$('office-case').value||(!pending&&!Object.keys(classes).some(writable))||Boolean(selected&&!writable(selected.classification));
  $('office-submit').textContent=pending?'Reintentar guardado':'Guardar archivo';
  $('office-case').disabled=busy||Boolean(pending);
  for(const button of $('office-files').querySelectorAll('[data-write]'))button.disabled=busy||Boolean(pending)||!writable(button.dataset.write);
 }
 async function work(fn){
  if(busy||!allowed())return;
  const generation=epoch;
  const check=()=>{if(epoch!==generation||!allowed())throw Error('La sesión cambió');};
  busy=true;controls();
  try{await fn(check);}
  catch(error){if(epoch===generation)notice(error.message,true);}
  finally{if(epoch===generation){busy=false;controls();}}
 }
 function resetEditor(){
  pending=null;selected=null;
  $('office-form').reset();
  $('office-class').replaceChildren(...Object.entries(classes).filter(([key])=>writable(key)).map(([key,label])=>option(key,label)));
  $('office-editor-title').textContent='Registrar archivo de trabajo';
  controls();
 }
 async function load(check){
  const id=$('office-case').value;
  rows=id?await getContext().client.listDocumentVersions(id):[];
  check();render();
 }
 function render(){
  const type=$('office-type').value,query=$('office-query').value.trim().toLocaleLowerCase('es');
  const list=$('office-files');list.replaceChildren();
  const visible=heads().filter(v=>types[v.file?.mime_type]&&(!type||types[v.file.mime_type].name===type)&&(!query||v.title.toLocaleLowerCase('es').includes(query)));
  for(const head of visible){
   const item=node('article','','item'),format=types[head.file.mime_type];
   const revise=node('button','Añadir revisión','secondary');
   revise.type='button';revise.dataset.write=head.classification;
   revise.onclick=()=>{
    selected=head;
    $('office-title').value=head.title;
    $('office-class').replaceChildren(option(head.classification,classes[head.classification]));
    $('office-note').value='';$('office-file').value='';
    $('office-editor-title').textContent='Nueva revisión de '+head.title;
    controls();$('office-form').scrollIntoView({behavior:'smooth',block:'start'});
   };
   const history=node('details');
   history.append(node('summary','Versiones y archivos originales'));
   for(const version of rows.filter(row=>row.group_id===head.group_id).sort((a,b)=>b.revision-a.revision)){
    const entry=node('div','','item'),download=node('button','Descargar versión '+version.revision,'secondary');
    download.type='button';
    download.onclick=()=>work(async check=>{
     if(!version.file)throw Error('El archivo de esta versión no está disponible');
     const {blob}=await getContext().client.downloadDocument(version.file);
     check();
     const url=URL.createObjectURL(blob),link=node('a');
     link.href=url;link.download=version.file.object_path.split('/').pop();link.click();
     setTimeout(()=>URL.revokeObjectURL(url),30000);
    });
    entry.append(node('strong','Versión '+version.revision+' · '+stamp(version.created_at)),
     node('p',version.origin_note,'small muted'),download);
    history.append(entry);
   }
   item.append(node('h3',head.title),node('p',format.name+' · '+classes[head.classification]+' · versión '+head.revision,'small muted'),revise,history);
   list.append(item);
  }
  if(!visible.length)list.append(node('p',$('office-case').value?'No hay archivos que coincidan con los filtros.':'Selecciona un expediente para abrir sus archivos.','empty-state'));
  controls();
 }
 $('office-form').onsubmit=event=>{
  event.preventDefault();
  work(async check=>{
   const client=getContext().client;
   if(!pending){
    const file=$('office-file').files[0],format=types[file?.type];
    if(!file||!file.size)throw Error('Selecciona un archivo que no esté vacío.');
    if(file.size>5242880)throw Error('El archivo supera el límite de 5 MiB.');
    if(!format||!file.name.toLowerCase().endsWith(format.extension))throw Error('Selecciona un archivo DOCX, XLSX o PPTX');
    if(selected&&file.type!==selected.file.mime_type)throw Error('La revisión debe conservar el formato de la serie');
    pending={caseId:$('office-case').value,classification:$('office-class').value,title:$('office-title').value.trim(),
     originNote:$('office-note').value.trim(),file,groupId:selected?.group_id||null,previousId:selected?.id||null,
     newGroupId:selected?null:crypto.randomUUID(),metadata:null,uploaded:false};
   }
   const draft=pending;
   const current=await client.listDocumentVersions(draft.caseId);
   check();
   const group=draft.groupId||draft.newGroupId;
   const completed=current.find(v=>v.group_id===group&&v.file_id===draft.metadata?.id);
   if(!completed){
    const head=current.filter(v=>v.group_id===group).sort((a,b)=>b.revision-a.revision)[0];
    if((head?.id||null)!==draft.previousId)throw Error('La serie cambió. Abre un nuevo registro para consultar la versión actual.');
    if(draft.metadata&&!draft.uploaded){
     await client.retryDocumentUpload({document:draft.metadata,file:draft.file});
     check();draft.uploaded=true;
    }
    if(!draft.metadata){
     try{
      const upload=await client.uploadDocument({firmId:getContext().staff.firm_id,caseId:draft.caseId,
       classification:draft.classification,title:draft.title,file:draft.file});
      check();draft.metadata=upload.metadata;draft.uploaded=true;
     }catch(error){if(error.document)draft.metadata=error.document;throw error;}
    }
    await client.registerDocumentVersion({groupId:draft.groupId,previousId:draft.previousId,newGroupId:draft.newGroupId,
     caseId:draft.caseId,classification:draft.classification,title:draft.title,originNote:draft.originNote,fileId:draft.metadata.id});
    check();
   }
   resetEditor();await load(check);
   notice('Archivo guardado con su versión e historial.');
  });
 };
 $('office-new').onclick=()=>{resetEditor();work(load);};
 $('office-refresh').onclick=()=>work(load);
 $('office-type').onchange=render;
 $('office-query').oninput=render;
 $('office-case').onchange=()=>{resetEditor();work(load);};
 return {
  open(){
   if(busy||pending)return;
   const previous=$('office-case').value,cases=getContext().cases||[];
   $('office-case').replaceChildren(option('','Selecciona un expediente'),...cases.map(c=>option(c.id,c.title)));
   if(cases.some(c=>c.id===previous))$('office-case').value=previous;
   resetEditor();work(load);
  },
  reset(){
   epoch++;busy=false;rows=[];pending=null;selected=null;
   $('office-case').replaceChildren();$('office-files').replaceChildren();resetEditor();
  }
 };
}
