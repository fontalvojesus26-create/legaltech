const root=document.getElementById('app');
let session=null,tab='panel',cases=[],clients=[],selectedCase=null,staff=[],selectedSource=null,legalQuery='',legalAuthority='';
function element(tag,text,cls){const e=document.createElement(tag);if(text!==undefined && text!==null)e.textContent=String(text);if(cls)e.className=cls;return e;}
function append(parent,...nodes){nodes.forEach(n=>parent.append(n));return parent;}
function div(cls){return element('div',null,cls)}
function button(label,click,cls=''){const e=element('button',label,cls);e.addEventListener('click',click);return e;}
function input(placeholder='',type='text'){const e=document.createElement('input');e.type=type;e.placeholder=placeholder;return e;}
function select(options){const e=document.createElement('select');for(const [value,label] of options){const o=element('option',label);o.value=value;e.append(o);}return e;}
function formField(label,control){const box=div();append(box,element('label',label),control);return box;}
function showNotice(msg,kind='error'){document.querySelector('#notice')?.remove();const notice=element('div',msg,kind);notice.id='notice';const shell=document.querySelector('.shell');shell?.prepend(notice);}
async function api(path,method='GET',body){
 const headers={'Accept':'application/json'};
 if(method!=='GET'){headers['Content-Type']='application/json';if(session?.csrf)headers['X-CSRF-Token']=session.csrf;}
 const response=await fetch(path,{method,credentials:'same-origin',headers,body:body===undefined?undefined:JSON.stringify(body)});
 const json=await response.json();
 if(!response.ok)throw Error(json.error||'Error de comunicación');
 return json;
}
async function action(work){try{await work();await refresh();}catch(e){showNotice(e.message);}}
async function refresh(){
 const results=await Promise.all([api('/api/cases'),api('/api/clients')]);cases=results[0].items;clients=results[1].items;
 if(!cases.some(c=>c.id===selectedCase))selectedCase=cases[0]?.id||null;
 render();
}
function shell(){
 root.replaceChildren();const top=div('top');const brand=div();append(brand,element('strong','⚖ 777 LEGALTECH'),element('small','Gestión jurídica · v0.5.1 · nube en revisión'));
 const profile=div('row');append(profile,element('span',`${session.user.name} · ${session.user.role}`,'small'),button('Cerrar sesión',async()=>{try{await api('/api/logout','POST');session=null;root.replaceChildren();renderLogin();}catch(e){showNotice(e.message);}},'secondary'));
 append(top,brand,profile);
 const warning=element('div','ENTORNO DE PRUEBA: no conectado a Supabase para almacenar información. La sincronización remota está deshabilitada por seguridad.','banner');
 const main=div('shell');const tabs=div('tabs');
 for(const [key,name] of [['panel','Inicio'],['expedientes','Expedientes'],['clientes','Clientes y Ley 1581'],['actuaciones','Actuaciones'],['terminos','Términos'],['documentos','Documentos'],['biblioteca','Biblioteca jurídica'],['analisis','Taller documental'],['supabase','Supabase (v0.5)'],['equipo','Equipo y auditoría']]){
  if(key==='equipo' && session.user.role!=='abogado')continue;
  const b=button(name,()=>{tab=key;render();});if(tab===key)b.classList.add('active');tabs.append(b);
 }
 const content=div();content.id='content';append(main,tabs,content);
 append(root,top,warning,main,element('footer','777 LEGALTECH v0.5.1 · Modo local. Sincronización remota deshabilitada.'));
 return content;
}
function render(){if(!session)return renderLogin();const content=shell();
 if(tab==='panel')renderDashboard(content);else if(tab==='clientes')renderClients(content);else if(tab==='expedientes')renderCases(content);
 else if(tab==='actuaciones')renderEvents(content);else if(tab==='terminos')renderDeadlines(content);else if(tab==='documentos')renderDocuments(content);else if(tab==='biblioteca')renderLegalLibrary(content);else if(tab==='analisis')renderAnalysis(content).catch(e=>showNotice(e.message));else if(tab==='supabase')renderSupabase(content).catch(e=>showNotice(e.message));
 else renderTeam(content);
}
function renderLogin(){
 root.replaceChildren();const login=div('login card');append(login,element('h1','777 LEGALTECH'),element('p','Inicio de sesión del prototipo local. Las credenciales se generan mediante npm run seed.','muted'));
 const email=input('Correo ficticio','email'),password=input('Contraseña generada','password');
 const f=document.createElement('form');append(f,formField('Correo electrónico',email),formField('Contraseña',password));const submit=element('button','Ingresar');submit.type='submit';f.append(submit);
 f.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;try{session=await api('/api/login','POST',{email:email.value,password:password.value});await refresh();}catch(err){const old=login.querySelector('.error');old?.remove();login.append(element('p',err.message,'error'));}finally{submit.disabled=false;}});
 append(login,f);const banner=element('p','No es un entorno de producción. Nunca cargue información confidencial.','muted small');append(root,login,banner);
}
function renderDashboard(content){
 append(content,element('h1','Panel de trabajo'),element('p','Resumen de asuntos asignados. Las fechas se capturan manualmente, no representan cálculos jurídicos automáticos.','muted'));
 const cards=div('quad');const labels=[['cases','Mis expedientes'],['unreviewed','Fechas sin revisar'],['past_dates','Fechas propuestas pasadas'],['upcoming','Próximos 7 días revisados'],['completed','Tareas cerradas']];
 for(const [k,l] of labels){const c=div('metric');c.id='stat-'+k;append(c,element('span',l,'small muted'),element('b','…'));cards.append(c);}content.append(cards);
 const wrap=div('card');append(wrap,element('h3','Atajos'),element('p','Cada expediente conserva un historial de actuaciones, documentos y análisis. Sincronización remota pendiente de revisión.','muted'));
 const buttons=div('row wrap');for(const [key,l] of [['expedientes','Ver expedientes'],['actuaciones','Registrar actuación'],['terminos','Control de términos'],['supabase','Estado de Supabase']])buttons.append(button(l,()=>{tab=key;render();},'secondary'));wrap.append(buttons);content.append(wrap);
 api('/api/dashboard').then(data=>{if(!cards.isConnected)return;for(const [k] of labels){const b=cards.querySelector('#stat-'+k+' b');if(b)b.textContent=String(data.summary[k]??0);}const p=element('p','Fecha local de referencia: '+data.as_of+' · Sin cómputo jurídico automático.','tiny muted');content.append(p);}).catch(err=>showNotice(err.message));
}
function classificationOptions(){return session.user.role==='abogado'?[['administrativo','Administrativo'],['trabajo','Trabajo jurídico'],['reservado','Reservado'],['secreto_profesional','Secreto profesional']]:session.user.role==='auxiliar'?[['administrativo','Administrativo'],['trabajo','Trabajo jurídico']]:[['administrativo','Administrativo']];}
function renderEvents(content){
 append(content,element('h1','Cronología procesal'),element('p','Registre actuaciones y notificaciones con clasificación de acceso. Cada fecha proviene del usuario, no de sincronización judicial.','muted'));
 if(!cases.length){content.append(element('p','No tiene expedientes asignados.','muted'));return;}
 const picker=casePicker();picker.value=selectedCase;picker.addEventListener('change',()=>{selectedCase=picker.value;render();});content.append(formField('Expediente',picker));
 const id=selectedCase,type=select([['notificacion','Notificación'],['audiencia','Audiencia'],['providencia','Providencia'],['radicacion','Radicación'],['prueba','Prueba'],['otra','Otra']]),title=input('Título de la actuación'),date=input('','date'),notes=document.createElement('textarea'),visibility=select(classificationOptions());
 date.value=new Date().toISOString().slice(0,10);notes.placeholder='Descripción objetiva de lo ocurrido, con soporte verificable.';
 const card=div('card');append(card,element('h3','Agregar actuación'),formField('Tipo',type),formField('Fecha del acto',date),formField('Título',title),formField('Descripción',notes),formField('Nivel de acceso',visibility),button('Registrar en cronología',()=>action(async()=>{
  await api(`/api/cases/${id}/events`,'POST',{event_type:type.value,title:title.value,event_date:date.value,notes:notes.value,classification:visibility.value});showNotice('Actuación incorporada a la cronología','success');
 })));content.append(card);
 const list=div('card list');append(list,element('h3','Historial de actuaciones'),element('p','Cargando…','muted'));content.append(list);
 api(`/api/cases/${id}/events`).then(data=>{if(!list.isConnected)return;list.replaceChildren(element('h3',`Actuaciones visibles (${data.items.length})`));
  for(const e of data.items){const item=div('item');append(item,element('p',e.event_date+' · '+e.event_type+' · '+e.classification,'small muted'),element('strong',e.title),element('p',e.notes),element('p','Registró: '+e.author_name,'tiny muted'));list.append(item);}
  if(!data.items.length)list.append(element('p','Todavía no se han registrado actuaciones visibles para este perfil.','muted'));
 }).catch(err=>showNotice(err.message));
}
function renderClients(content){
 append(content,element('h1','Recepción de clientes y Ley 1581'),element('p','Un cliente solo es visible para quien lo registra, el abogado receptor designado y el equipo de sus expedientes. En v0.5 puede registrar autorizaciones de tratamiento y solicitudes Habeas Data (paridad con legaltech.privacy_records en Supabase).','muted'));
 const card=div('card'),name=input('Persona ficticia'),lawyer=select([['','Pendiente de asignación']]);
 append(card,element('h3','Crear cliente de demostración'),formField('Nombre ficticio',name),formField('Abogado receptor',lawyer),button('Registrar cliente',()=>action(async()=>{
  await api('/api/clients','POST',{name:name.value,intake_lawyer_id:lawyer.value||null});showNotice('Cliente registrado y recepcionado','success');
 })));content.append(card);
 const list=div('card list');append(list,element('h3',`Clientes disponibles (${clients.length})`));
 api('/api/lawyers').then(response=>{
  if(!card.isConnected)return;
  for(const u of response.items){const option=element('option',u.name);option.value=u.id;lawyer.append(option);}
  if(session.user.role==='abogado')lawyer.value=session.user.id;
  for(const c of clients){
   const item=div('item'),row=div('row wrap');
   const basisOk=c.privacy_basis==='autorizacion'||c.privacy_basis==='otra_base';
   append(row,element('strong',c.name),element('span',`Base Ley 1581: ${c.privacy_basis} (${c.privacy_records_count||0} reg.)`,'pill '+(basisOk?'validated':'pending')));
   append(item,row,element('p',`Código: ${c.id}`,'small muted'));
   if(c.created_by===session.user.id){const choice=select([['','Seleccione abogado receptor'],...response.items.map(u=>[u.id,u.name])]);choice.value=c.intake_lawyer_id||'';
    append(item,formField('Abogado receptor asignado',choice),button('Actualizar recepción',()=>action(async()=>{
     await api(`/api/clients/${c.id}/assign`,'POST',{intake_lawyer_id:choice.value});showNotice('Abogado receptor actualizado','success');
    }),'secondary'));}
   item.append(button('Gestionar privacidad / Habeas Data',async()=>{
    item.querySelector('.privacy-panel')?.remove();
    const panel=div('detail privacy-panel');panel.append(element('p','Consultando registros Ley 1581…','small muted'));item.append(panel);
    try{
     const pr=await api(`/api/clients/${c.id}/privacy`);
     panel.replaceChildren(element('h3','Registros de privacidad y Habeas Data (Ley 1581 de 2012)'));
     for(const r of pr.items){
      const rbox=div('item');
      append(rbox,element('strong',`${r.record_type} · ${r.channel} · ${r.status}`),element('p',r.basis_or_purpose,'small'),element('p',`${r.recorded_at} · Registró: ${r.author_name}`,'tiny muted'));
      panel.append(rbox);
     }
     if(!pr.items.length)panel.append(element('p','Sin registros de privacidad todavía.','small muted'));
     const rtype=select([['autorizacion','Autorización del titular'],['otra_base','Otra base legal habilitante'],['consulta','Consulta Habeas Data (art. 14)'],['reclamo','Reclamo / corrección (art. 15)'],['rectificacion','Rectificación de datos'],['supresion','Solicitud de supresión']]);
     const rchannel=select([['escrito','Escrito'],['correo','Correo electrónico'],['presencial','Presencial'],['portal','Portal web'],['otro','Otro canal']]);
     const rpurpose=area('Describa la finalidad, constancia o alcance de la solicitud (mínimo 15 caracteres)',2);
     append(panel,formField('Tipo de registro',rtype),formField('Canal',rchannel),formField('Soporte y finalidad',rpurpose),button('Registrar constancia Ley 1581',()=>action(async()=>{
      await api(`/api/clients/${c.id}/privacy`,'POST',{record_type:rtype.value,channel:rchannel.value,basis_or_purpose:rpurpose.value});
      showNotice('Registro de privacidad incorporado','success');
     })));
    }catch(e){showNotice(e.message);}
   },'secondary'));
   list.append(item);
  }
  if(!clients.length)list.append(element('p','Aún no hay registros visibles.','muted'));
 }).catch(err=>showNotice(err.message));content.append(list);
}
function renderCases(content){
 append(content,element('h1','Expedientes'));
 const stats=div('triple');for(const [label,count] of [['Expedientes asignados',cases.length],['Clientes visibles',clients.length],['Rol actual',session.user.role]]){
  const m=div('metric');append(m,element('span',label,'small muted'),element('b',count));stats.append(m);
 }content.append(stats);
 if(session.user.role==='abogado'){
  const card=div('card'),title=input('Asunto del expediente'),number=input('Radicado externo (opcional)'),specialty=select([['disciplinario','Disciplinario'],['contencioso_administrativo','Contencioso administrativo'],['penal','Penal ordinario'],['penal_militar_policial','Penal militar y policial'],['constitucional','Constitucional'],['seguridad_social','Seguridad social']]),client=select(clients.map(c=>[c.id,c.name]));
  append(card,element('h3','Apertura de expediente'),formField('Cliente visible',client),formField('Asunto',title),formField('Especialidad',specialty),formField('Radicado',number),button('Crear expediente',()=>action(async()=>{await api('/api/cases','POST',{client_id:client.value,title:title.value,specialty:specialty.value,case_number:number.value});showNotice('Expediente creado','success');})));
  if(!clients.length)card.append(element('p','Debe crear primero un cliente.','muted'));content.append(card);
 }
 const list=div('card list');append(list,element('h3',`Mis asuntos (${cases.length})`));
 for(const c of cases){const item=div('item');append(item,element('strong',c.title),element('p',`${c.code} · ${c.specialty} · ${c.client_name}`,'small muted'),element('span',c.status,'pill'));list.append(item);}
 if(!cases.length)list.append(element('p','No hay expedientes asignados a este usuario.','muted'));content.append(list);
}
function casePicker(){return select(cases.map(c=>[c.id,`${c.code} — ${c.title}`]));}
async function getCaseSub(sub){if(!selectedCase)return [];return (await api(`/api/cases/${selectedCase}/${sub}`)).items;}
function renderDeadlines(content){
 append(content,element('h1','Términos y tareas'),element('p','Ninguna fecha es calculada jurídicamente por la app. Una fecha revisada requiere fundamento del abogado; su cierre requiere constancia de cumplimiento.','muted'));
 if(!cases.length){content.append(element('p','No hay expedientes asignados.'));return;}
 const picker=casePicker();picker.value=selectedCase;picker.addEventListener('change',()=>{selectedCase=picker.value;render();});content.append(formField('Expediente',picker));
 const id=selectedCase,card=div('card'),title=input('Ej. Preparación de recurso'),date=input('','date'),trigger=input('','date'),source=input('Fuente de la fecha propuesta'),rule=input('Norma aplicable o regla que deberá comprobarse');
 const method=select([['','Sin especificar'],['personal','Personal'],['electronica','Electrónica'],['estado','Estado'],['estrados','Estrados'],['aviso','Aviso'],['otra','Otra']]);
 append(card,element('h3','Nueva fecha propuesta'),formField('Actuación',title),formField('Fecha propuesta para control',date),formField('Fecha de acto/notificación (opcional)',trigger),formField('Medio (opcional)',method),formField('Fundamento o fuente documental',source),formField('Norma o regla de cómputo (opcional)',rule));
 const assignee=select([['','Sin asignar']]);const assigneeWrap=formField('Responsable asignado (opcional)',assignee);card.append(assigneeWrap);
 api(`/api/cases/${id}/members`).then(d=>{if(!assignee.isConnected)return;for(const m of d.items){const o=element('option',`${m.name} (${m.role})`);o.value=m.id;assignee.append(o);}}).catch(()=>{});
 card.append(button('Crear pendiente de revisión',()=>action(async()=>{await api(`/api/cases/${id}/deadlines`,'POST',{
  title:title.value,due_date:date.value,trigger_date:trigger.value||null,notification_method:method.value||null,rule_reference:rule.value||null,assigned_to:assignee.value||null,source_note:source.value});showNotice('Fecha propuesta registrada; todavía no validada','success');})));
 content.append(card);
 const list=div('card list');append(list,element('h3','Términos del expediente'),element('p','Consultando…','muted'));content.append(list);
 api(`/api/cases/${id}/deadlines`).then(data=>{
  if(!list.isConnected)return;const items=data.items;list.replaceChildren(element('h3',`Fechas y tareas (${items.length})`));
  for(const t of items){const item=div('item'),row=div('row wrap');const state=t.completed_at?'Cerrado con constancia':t.validated_at?'Revisión jurídica registrada':'Por revisar';
   append(row,element('strong',t.title),element('span',state,`pill ${t.completed_at?'validated':t.validated_at?'validated':'pending'}`));
   append(item,row,element('p',`Fecha propuesta: ${t.due_date} · ${t.assignee_name||'Sin responsable asignado'}`),
     element('p',`Soporte: ${t.source_note}`,'muted small'));
   if(t.trigger_date)item.append(element('p',`Fecha origen: ${t.trigger_date} · Medio: ${t.notification_method||'sin especificar'}`,'small'));
   if(t.rule_reference)item.append(element('p',`Regla: ${t.rule_reference}`,'small'));
   if(t.validation_note)item.append(element('p',`Revisión jurídica: ${t.validation_note}`,'small'));
   if(t.completion_note)item.append(element('p',`Constancia de cierre: ${t.completion_note}`,'small'));
   if(session.user.role==='abogado'&&!t.completed_at){
    if(!t.validated_at){const note=document.createElement('textarea');note.placeholder='Fundamento jurídico y cómputo revisado (mínimo 15 caracteres)';
     append(item,formField('Revisión por abogado',note),button('Registrar revisión humana',()=>action(async()=>{
      await api(`/api/cases/${id}/deadlines/${t.id}/validate`,'POST',{validation_note:note.value});showNotice('Revisión humana registrada','success');
     })));}
    else{const note=document.createElement('textarea');note.placeholder='Radicado, constancia o evidencia del cumplimiento';
     append(item,formField('Constancia de cumplimiento',note),button('Cerrar con constancia',()=>action(async()=>{
      await api(`/api/cases/${id}/deadlines/${t.id}/complete`,'POST',{completion_note:note.value});showNotice('Tarea cerrada con constancia','success');
     }),'secondary'));}
    if(cases.find(c=>c.id===id)?.owner_id===session.user.id){const revisedDate=input('','date'),why=input('Justificación para rectificar la fecha');revisedDate.value=t.due_date;
      append(item,element('p','Rectificación controlada: cancela la revisión jurídica anterior.','tiny muted'),formField('Nueva fecha propuesta',revisedDate),formField('Motivo de corrección',why),button('Rectificar y requerir nueva revisión',()=>action(async()=>{
       await api(`/api/cases/${id}/deadlines/${t.id}/revise`,'POST',{due_date:revisedDate.value,source_note:why.value});showNotice('Fecha rectificada; revisión anterior invalidada','success');
      }),'secondary'));}
   }
   list.append(item);
  }
  if(!items.length)list.append(element('p','Sin términos todavía.','muted'));
 }).catch(err=>showNotice(err.message));
}
function renderDocuments(content){
 append(content,element('h1','Repositorio documental'),element('p','Solo documentos ficticios. El almacenamiento remoto está deshabilitado preventivamente.','muted'));
 if(!cases.length){content.append(element('p','No hay expedientes asignados.'));return;}
 const picker=casePicker();picker.value=selectedCase;picker.addEventListener('change',()=>{selectedCase=picker.value;render();});content.append(formField('Expediente',picker));
 const title=input('Nombre identificable del documento'),upload=input('','file');upload.accept='.pdf,.docx,.txt';
 const classes=classificationOptions();
 const classification=select(classes),card=div('card');
 append(card,element('h3','Cargar documento'),formField('Título',title),formField('Clasificación',classification),formField('PDF, DOCX o TXT · máximo 5 MB',upload),button('Cargar prueba ficticia',()=>action(async()=>{
  const file=upload.files[0];if(!file)throw Error('Seleccione un archivo');if(file.size>5*1024*1024)throw Error('Máximo 5 MB');
  const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});
  await api(`/api/cases/${selectedCase}/documents`,'POST',{title:title.value,classification:classification.value,filename:file.name,base64:data});
  showNotice('Archivo de prueba almacenado','success');
 })));
 content.append(card);
 const list=div('card list');append(list,element('h3','Documentos accesibles'),element('p','Consultando…','muted'));content.append(list);
 getCaseSub('documents').then(items=>{
  list.replaceChildren(element('h3',`Documentos visibles (${items.length})`));
  for(const d of items){const item=div('item');append(item,element('strong',d.title),element('p',`${d.original_name} · ${d.classification} · ${(d.size_bytes/1024).toFixed(1)} KB · almacenamiento: ${d.storage_provider||'local'}`,'small muted'),element('p',`SHA-256: ${d.sha256}`,'tiny muted'),button('Descargar',()=>{window.location.href=`/api/cases/${selectedCase}/documents/${d.id}/download`;},'secondary'));list.append(item);}
  if(!items.length)list.append(element('p','Sin documentos visibles para su perfil.','muted'));
 }).catch(err=>showNotice(err.message));
}

function externalLink(url,label){const a=element('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function fieldForm(label,control){return formField(label,control);}
function legalAuthorities(){return [['','Todas las corporaciones'],['corte_constitucional','Corte Constitucional'],['consejo_estado','Consejo de Estado'],['corte_suprema','Corte Suprema de Justicia'],['legislacion','Legislación'],['procuraduria','Procuraduría']];}
function renderLegalLibrary(content){
 append(content,element('h1','Biblioteca jurídica 777'),element('p','Búsqueda local de fichas ingresadas manualmente. Las referencias no se verifican automáticamente. Los textos deben cotejarse con el original antes de usarlos en memoriales.','muted'));
 const portals=div('card');append(portals,element('h3','Fuentes oficiales de consulta'));
 const portalLinks=div('row wrap');for(const [label,url] of [
  ['Corte Constitucional','https://www.corteconstitucional.gov.co/relatoria/'],
  ['Consejo de Estado','https://consejodeestado.gov.co/buscador-de-jurisprudencia2/index.htm'],
  ['Corte Suprema','https://cortesuprema.gov.co/corte/index.php/jurisprudencia/'],
  ['SUIN-Juriscol','https://www.suin-juriscol.gov.co/']])portalLinks.append(externalLink(url,label));portals.append(portalLinks);content.append(portals);
 const searchCard=div('card'),search=input('Buscar tesis, número, radicado, tema o texto'),court=select(legalAuthorities());search.value=legalQuery;court.value=legalAuthority;
 const go=async()=>{legalQuery=search.value.trim();legalAuthority=court.value;await loadLegalResults();};
 search.addEventListener('keydown',e=>{if(e.key==='Enter')go();});
 append(searchCard,element('h3','Buscador de providencias y legislación'),formField('Palabras o radicado',search),formField('Corporación',court),button('Buscar en la biblioteca',()=>go()));content.append(searchCard);
 const searchResults=div('card list');searchResults.id='legal-results';append(searchResults,element('p','Consultando el índice local…','muted'));content.append(searchResults);
 const detail=div('card');detail.id='legal-detail';content.append(detail);
 if(session.user.role!=='secretaria'&&cases.length)renderCaseReferencePanel(content);
 if(session.user.role==='abogado'){
  const form=div('card');append(form,element('h3','Crear ficha documental (pendiente de revisión)'),element('p','El enlace oficial debe conducir al texto concreto y no solo a la página general de la Relatoría.','small muted'));
  const type=select([['sentencia','Sentencia'],['auto','Auto'],['ley','Ley'],['decreto','Decreto'],['doctrina','Doctrina'],['otra','Otra fuente']]);
  const authority=select(legalAuthorities().slice(1));
  const title=input('Asunto o título'),identifier=input('Ej.: SU-091/2016'),docket=input('Radicación (si se conoce)'),date=input('','date'),rapporteur=input('Magistrado/consejero ponente'),chamber=input('Sala o sección');
  const topics=input('Temas jurídicos separados por comas'),summary=document.createElement('textarea'),official=input('https://...','url');
  summary.placeholder='Reseña jurídica y alcance. Distinguir expresamente hechos, tesis y decisión.';
  append(form,formField('Tipo documental',type),formField('Corporación',authority),formField('Título',title),formField('Identificador exacto',identifier),formField('Radicado (opcional)',docket),formField('Fecha de decisión',date),formField('Ponente (opcional)',rapporteur),formField('Sala o sección (opcional)',chamber),formField('Temas',topics),formField('Reseña técnica',summary),formField('Enlace a documento oficial',official));
  form.append(button('Crear ficha pendiente de revisión',()=>action(async()=>{
   const r=await api('/api/legal/sources','POST',{kind:type.value,authority:authority.value,title:title.value,identifier:identifier.value,docket:docket.value,decision_date:date.value||null,rapporteur:rapporteur.value,chamber:chamber.value,topics:topics.value,summary:summary.value,official_url:official.value});
   selectedSource=r.id;tab='biblioteca';showNotice('Ficha creada: requiere incorporar fragmentos y revisar','success');
  })));
  content.append(form);
 }
 loadLegalResults();
}

function renderCaseReferencePanel(content){
 const box=div('card'),picker=casePicker();picker.value=selectedCase;
 append(box,element('h3','Investigaciones vinculadas a expedientes'),element('p','Las notas de pertinencia son internas del expediente. Una ficha rectificada pierde su revisión, aunque la referencia vinculada conserva su historial.','small muted'),formField('Expediente',picker));
 const results=div('list');results.append(element('p','Consultando vínculos…','muted'));box.append(results);content.append(box);
 async function fetchRefs(){
  results.replaceChildren(element('p','Consultando…','muted'));
  try{const r=await api(`/api/cases/${picker.value}/legal-references`);if(!results.isConnected)return;
   results.replaceChildren();
   for(const item of r.items){
    const entry=div('item');append(entry,element('strong',item.identifier+' · '+item.locator),element('p',item.relevance_note,'small'),element('p',item.exact_text,'small muted'),element('span',item.status==='revisada'&&item.revision===item.approved_revision?'Revisión interna vigente':'Revisión pendiente o invalidada','pill '+(item.status==='revisada'&&item.revision===item.approved_revision?'validated':'pending')),
     button('Abrir ficha de fuente',()=>{selectedSource=item.source_id;loadLegalDetail(item.source_id);},'secondary'));
    results.append(entry);
   }
   if(!r.items.length)results.append(element('p','No hay referencias vinculadas a este expediente.','muted'));
  }catch(e){results.replaceChildren(element('p',e.message,'error'));}
 }
 picker.addEventListener('change',()=>{selectedCase=picker.value;fetchRefs();});fetchRefs();
}
async function loadLegalResults(){
 const root=document.querySelector('#legal-results');if(!root)return;
 root.replaceChildren(element('p','Buscando en fichas locales…','muted'));
 try{
  const query=new URLSearchParams({q:legalQuery,authority:legalAuthority});const result=await api('/api/legal/sources?'+query.toString());
  if(!root.isConnected)return;
  root.replaceChildren(element('h3',`Resultados (${result.items.length})`));
  for(const s of result.items){
   const item=div('item');const label=s.status==='revisada'?'Revisada por abogado':s.status==='observada'?'Observada':'Pendiente';
   const pill=element('span',label,'pill '+(s.status==='revisada'?'validated':'pending'));
   append(item,element('strong',s.identifier+' · '+s.title),pill,element('p',`${s.authority.replace(/_/g,' ')} · ${s.decision_date||'sin fecha'} · ${s.passages_count} fragmento(s)`,'small muted'),element('p',s.topics,'small'),button('Abrir ficha',()=>{selectedSource=s.id;loadLegalDetail(s.id);},'secondary'));
   root.append(item);
  }
  if(!result.items.length)root.append(element('p','Sin coincidencias. La biblioteca comienza vacía; no se inventan sentencias ni se indexan portales externos automáticamente.','muted'));
  if(selectedSource)loadLegalDetail(selectedSource);
 }catch(e){root.replaceChildren(element('p',e.message,'error'));}
}
async function loadLegalDetail(id){
 const root=document.querySelector('#legal-detail');if(!root)return;
 root.replaceChildren(element('p','Consultando ficha…','muted'));
 try{
  const data=await api(`/api/legal/sources/${id}`),s=data.source;
  if(!root.isConnected||selectedSource!==id)return;
  root.replaceChildren(element('h3',s.identifier+' · '+s.title),element('p',`Autoridad: ${s.authority.replace(/_/g,' ')} · Estado: ${s.status} · Versión: ${s.revision}`,'small muted'),
    element('p',`Fecha: ${s.decision_date||'no registrada'} · Radicado: ${s.docket||'no registrado'} · Ponente: ${s.rapporteur||'no registrado'}`,'small muted'),
    element('p',s.summary),externalLink(s.official_url,'Abrir documento oficial ↗'));
  const stateMsg=element('p',s.status==='revisada'?'Revisión humana interna registrada. Compruebe contexto, actualidad y texto en la fuente.':'Esta ficha NO está lista para citar.','small '+(s.status==='revisada'?'validated':'pending'));root.append(stateMsg);
  const passageList=div('detail');append(passageList,element('h3','Fragmentos localizados'));
  for(const p of data.passages){
   const item=div('item');append(item,element('strong',p.locator),element('p',p.exact_text),element('p',p.analysis_note||'Sin comentario analítico','small muted'));
   if(data.copyable)item.append(button('Copiar cita con enlace',()=>action(async()=>{
    const r=await api(`/api/legal/sources/${id}/passages/${p.id}/citation`);
    await navigator.clipboard.writeText(r.citation);showNotice('Referencia copiada. Debe verificar vigencia, contexto y texto antes de radicar.','success');
   }),'secondary'));
   if(data.copyable&&session.user.role==='abogado'&&cases.length){
    const caseInput=select(cases.map(c=>[c.id,c.code+' · '+c.title])),reason=input('Razón concreta de pertinencia jurídica');
    append(item,formField('Vincular al expediente',caseInput),formField('Aplicación al caso',reason),button('Vincular referencia al expediente',()=>action(async()=>{
     await api(`/api/cases/${caseInput.value}/legal-references`,'POST',{passage_id:p.id,relevance_note:reason.value});showNotice('Referencia vinculada al expediente','success');
    }),'secondary'));
   }
   passageList.append(item);
  }
  if(!data.passages.length)passageList.append(element('p','No existen pasajes localizados.','muted'));
  root.append(passageList);
  if(session.user.role==='abogado'){
   const add=div('detail');const locator=input('Pág. 12, fundamento 4.2, párrafo 26…'),exact=document.createElement('textarea'),note=document.createElement('textarea');
   exact.placeholder='Copiar manualmente fragmento exacto y breve de la fuente oficial para cotejo.';note.placeholder='Nota de contexto y límites de aplicación.';
   append(add,element('h3','Añadir fragmento con ubicación exacta'),formField('Página o párrafo',locator),formField('Transcripción a comprobar',exact),formField('Comentario analítico (opcional)',note),button('Registrar pasaje e invalidar revisión previa',()=>action(async()=>{
    await api(`/api/legal/sources/${id}/passages`,'POST',{locator:locator.value,exact_text:exact.value,analysis_note:note.value});selectedSource=id;showNotice('Fragmento agregado. La ficha vuelve a estar pendiente de revisión.','success');
   })));
   const review=div('detail'),decision=select([['revisada','Revisada manualmente contra original'],['observada','Observada: no apta para citar']]),reviewNote=document.createElement('textarea');
   reviewNote.placeholder='Indique documento consultado, lugar exacto y comprobación realizada. Mínimo 30 caracteres.';
   append(review,element('h3','Constancia de revisión jurídica'),formField('Resultado',decision),formField('Soporte concreto de comprobación',reviewNote),button('Registrar revisión humana',()=>action(async()=>{
    await api(`/api/legal/sources/${id}/review`,'POST',{decision:decision.value,review_note:reviewNote.value});selectedSource=id;showNotice('Decisión de revisión registrada; verifique nuevamente antes de usar en un escrito.','success');
   })));
   root.append(add,review);
  }
 }catch(e){if(root.isConnected)root.replaceChildren(element('p',e.message,'error'));}
}
function renderTeam(content){
 append(content,element('h1','Equipo, permisos y auditoría'),element('p','La asignación del equipo es exclusiva del abogado titular. Revocar acceso elimina la visibilidad del expediente en la siguiente petición.','muted'));
 if(!cases.length){content.append(element('p','No hay expedientes asignados.'));return;}
 const picker=casePicker();picker.value=selectedCase;picker.addEventListener('change',()=>{selectedCase=picker.value;render();});content.append(formField('Expediente',picker));
 const id=selectedCase,list=div('card'),owner=cases.find(c=>c.id===id)?.owner_id===session.user.id;
 append(list,element('h3','Integrantes asignados'),element('p','Consultando…','muted'));content.append(list);
 Promise.all([api(`/api/cases/${id}/members`),api('/api/users')]).then(([memberResponse,dir])=>{
  if(!list.isConnected)return;list.replaceChildren(element('h3','Integrantes asignados'));
  for(const m of memberResponse.items){const row=div('item');append(row,element('strong',m.name),element('p',`${m.role} · reservado: ${m.reserved_access?'autorizado':'no autorizado'}`,'small muted'));
   if(owner && m.id!==session.user.id){row.append(button('Revocar acceso',()=>{if(!confirm('¿Revocar acceso de '+m.name+'?'))return;action(async()=>{
    await api(`/api/cases/${id}/members/${m.id}`,'DELETE');showNotice('Acceso revocado','success');});},'danger'));}
   list.append(row);
  }
  if(!owner)return;
  const target=select(dir.items.map(u=>[u.id,`${u.name} (${u.role})`])),reserved=input('','checkbox'),form=div('card');
  append(form,element('h3','Asignar o actualizar usuario'),formField('Integrante',target),formField('Acceso explícito a reservado (solo auxiliares)',reserved),button('Guardar asignación',()=>action(async()=>{
   await api(`/api/cases/${id}/members`,'POST',{user_id:target.value,reserved_access:reserved.checked});showNotice('Asignación registrada','success');
  })));content.append(form);
  const auditList=div('card');append(auditList,element('h3','Bitácora del expediente'),element('p','Consultando…','muted'));content.append(auditList);
  api(`/api/cases/${id}/audit`).then(result=>{if(!auditList.isConnected)return;auditList.replaceChildren(element('h3','Últimos registros de auditoría'));
   for(const ev of result.items.slice(0,25)){const r=div('item');append(r,element('strong',ev.action+' · '+ev.entity_type),element('p',`${ev.created_at} · ${ev.actor_name||'Sistema'} · ${ev.result}${ev.details?' · '+ev.details:''}`,'small muted'));auditList.append(r);}
   if(!result.items.length)auditList.append(element('p','Todavía no hay eventos auditables.','muted'));
  }).catch(err=>showNotice(err.message));
 }).catch(err=>showNotice(err.message));
}
(async()=>{try{session=await api('/api/me');await refresh();}catch{renderLogin();}})();

// v0.4 · Taller documental local. Todo el contenido es redactado o aprobado por personas.
function area(placeholder='',rows=5){const e=document.createElement('textarea');e.placeholder=placeholder;e.rows=rows;return e;}
async function renderAnalysis(content){
 append(content,element('h1','Taller de análisis documental'),element('p','Extraiga texto localmente, marque fragmentos literales y registre proposiciones. La aplicación no determina hechos probados, culpabilidad ni contradicciones. Los memoriales se generan como plantillas estructuradas, NO mediante IA.','muted'));
 if(!cases.length){content.append(element('p','No hay expedientes asignados.'));return;}
 const picker=casePicker();picker.value=selectedCase;picker.addEventListener('change',()=>{selectedCase=picker.value;render();});content.append(formField('Expediente',picker));
 const id=selectedCase,analysis=await api(`/api/cases/${id}/analysis`);
 const documents=div('card');append(documents,element('h3','1. Extraer documentos'),element('p','TXT y DOCX se extraen sin conexión. PDF requiere pdftotext/Poppler instalado y texto seleccionable. Los escaneos requieren OCR externo y cotejo humano.','small muted'));
 for(const d of analysis.documents){
  const item=div('item');append(item,element('strong',d.title),element('p',`${d.original_name} · ${d.classification} · ${d.extraction_method||'sin extracción'}`,'small muted'));
  item.append(button('Extraer texto',()=>action(async()=>{const result=await api(`/api/cases/${id}/documents/${d.id}/extract`,'POST',{});showNotice(`Extracción local: ${result.length} caracteres`, 'success');}),'secondary'));
  if(d.text_length){item.append(button('Consultar texto',async()=>{try{const r=await api(`/api/cases/${id}/analysis/documents/${d.id}/text`);const preview=element('pre',r.content,'source-preview');item.querySelector('pre')?.remove();item.append(preview);}catch(e){showNotice(e.message);}},'secondary'));}
  documents.append(item);
 }
 if(!analysis.documents.length)documents.append(element('p','Suba documentos de prueba desde la pestaña Documentos.','muted'));
 content.append(documents);
 const facts=div('card');append(facts,element('h3','2. Matriz de hechos y pruebas'),element('p','Copie un fragmento literal del documento extraído. Los datos y su interpretación son aportados por usuarios, no inferidos automáticamente.','small muted'));
 const indexed=analysis.documents.filter(d=>d.text_length>0);
 if(indexed.length){
  const doc=select(indexed.map(d=>[d.id,d.title+' · '+d.classification]));
  const issue=input('Ej.: existencia de orden de servicio'),locator=input('Ej.: folio 15 / página 3 (comprobar manualmente)'),proposition=area('Proposición fáctica concreta, sin valoraciones conclusivas',3),quote=area('Transcripción literal del documento extraído (mínimo 12 caracteres)',4),obs=area('Contexto, limitaciones, folio por cotejar (opcional)',2),stance=select([['respalda','El documento respalda esta proposición'],['contradice','El documento contradice esta proposición'],['contexto','Solo aporta contexto']]);
  append(facts,formField('Documento',doc),formField('Cuestión sometida a contraste',issue),formField('Página o folio cotejado',locator),formField('Proposición',proposition),formField('Fragmento literal',quote),formField('Relación que señala el operador',stance),formField('Nota',obs),button('Incorporar ficha, pendiente de revisión',()=>action(async()=>{
   await api(`/api/cases/${id}/analysis/facts`,'POST',{document_id:doc.value,issue_key:issue.value,locator:locator.value,proposition:proposition.value,exact_quote:quote.value,stance:stance.value,observation:obs.value});showNotice('Ficha creada; debe ser revisada por abogado','success');
  })));
 }else facts.append(element('p','Primero extraiga un documento visible.','muted'));
 content.append(facts);
 const list=div('card');append(list,element('h3',`Fichas probatorias (${analysis.facts.length})`));
 for(const f of analysis.facts){
  const item=div('item');append(item,element('strong',f.issue_key+' · '+f.stance),element('p',f.proposition),element('p','«'+f.exact_quote+'»','small'),element('p',f.original_name+' · '+f.locator+' · '+f.classification+' · '+(f.reviewed_at?'Revisión humana registrada':'Pendiente de cotejo'),'small muted'));
  if(session.user.role==='abogado'&&!f.reviewed_at){item.append(button('Revisar fragmento',()=>{
   const note=prompt('Describa el cotejo con el documento y su relevancia (mínimo 25 caracteres):');if(!note)return;
   action(async()=>{await api(`/api/cases/${id}/analysis/facts/${f.id}/review`,'POST',{review_note:note});showNotice('Cotejo humano registrado','success');});
  },'secondary'));}
  list.append(item);
 }
 if(!analysis.facts.length)list.append(element('p','Aún no hay fichas.','muted'));
 content.append(list);
 const contrasts=div('card');append(contrasts,element('h3',`3. Contrastes para revisar (${analysis.contrasts.length})`),element('p','Se muestran cuando hay fichas revisadas, con una misma cuestión, clasificadas de modo opuesto. No es una detección semántica ni demuestra una contradicción.','small muted'));
 for(const c of analysis.contrasts)append(contrasts,element('p',c.issue_key+': '+c.respalda.length+' respalda(n); '+c.contradice.length+' contradice(n). Requiere confrontación jurídica.'));
 if(!analysis.contrasts.length)contrasts.append(element('p','Sin contrastes clasificados por el equipo.','muted'));content.append(contrasts);
 const drafts=div('card');append(drafts,element('h3','4. Borradores revisables'),element('p','Integra fichas revisadas y pasajes jurisprudenciales revisados de la biblioteca vinculados al expediente. No inventa jurisprudencia ni redacta argumentos con IA.','small muted'));
 if(session.user.role==='abogado'){
  const title=input('Asunto del memorial'),template=select([['descargos','Descargos'],['peticion','Derecho de petición'],['alegatos','Alegatos'],['general','Memorial general']]);
  append(drafts,formField('Título',title),formField('Plantilla',template),button('Generar borrador estructurado',()=>action(async()=>{
   const result=await api(`/api/cases/${id}/analysis/drafts`,'POST',{title:title.value,template:template.value});showNotice(`Borrador generado de ${result.facts_used} fichas; ${result.legal_sources_used} referencias. Revisión obligatoria`, 'success');
  })));
 }
 for(const d of analysis.drafts){
  const item=div('item');append(item,element('strong',`${d.title} · ${d.template}`),element('p',`${d.status} · ${d.classification} · fuentes ${d.sources_current?'vigentes':'desactualizadas'}`,'small muted'));
  item.append(button('Abrir borrador',async()=>{try{
   const result=await api(`/api/cases/${id}/analysis/drafts/${d.id}`),draft=result.item;
   item.querySelector('.draft-editor')?.remove();const panel=div('draft-editor'),body=area('Texto',18);body.value=draft.content;
   append(panel,formField('Contenido editable, sujeto a verificación del abogado',body),element('p','La aprobación no radica ni envía el memorial. Compruebe hechos, folios, pretensiones, normas, vigencia y citas.','small muted'));
   if(session.user.role==='abogado'&&draft.status==='borrador'){
    panel.append(button('Guardar correcciones',()=>action(async()=>{
      await api(`/api/cases/${id}/analysis/drafts/${d.id}`,'PATCH',{content:body.value});showNotice('Correcciones guardadas; pendiente de aprobación','success');
    }),'secondary'));
    panel.append(button('Registrar aprobación humana',()=>{const note=prompt('Constancia de revisión: hechos, pruebas, jurisprudencia, competencia y términos (mínimo 35 caracteres)');if(!note)return;action(async()=>{
      await api(`/api/cases/${id}/analysis/drafts/${d.id}/approve`,'POST',{approval_note:note});showNotice('Aprobación registrada. Ninguna radicación externa efectuada.','success');
    });}));
   }
   panel.append(button('Descargar TXT',()=>window.location.assign(`/api/cases/${id}/analysis/drafts/${d.id}/download`),'secondary'));
   item.append(panel);
  }catch(e){showNotice(e.message);}},'secondary'));drafts.append(item);
 }
 content.append(drafts);
}

// v0.5 · Conexión directa con https://wwiyzwsgtwctuyxgjyjj.supabase.co
async function renderSupabase(content){
 append(content,element('h1','Supabase · evaluación de seguridad v0.5.1'),
   element('p','La versión recibida apuntaba a wwiyzwsgtwctuyxgjyjj, pero el conector autorizado en ChatGPT muestra otro proyecto. No se ha desplegado ni sincronizado información.','muted'));
 const st=await api('/api/supabase/status');
 const card=div('card');
 append(card,element('h3','Configuración local (no equivale a conexión autorizada)'),
   element('p','URL configurada: '+(st.project_url||'Sin configurar'),'small muted'),
   element('p','Modo: '+st.mode+' · Storage: '+st.storage_mode,'small muted'),
   element('p','Seguridad pendiente: Supabase Auth, pruebas RLS reales por rol, validación de políticas Storage, respaldo y revisión de migración.','small muted'));
 for(const item of st.security_checklist){
   const row=div('item row wrap');
   append(row,element('span',item.label),element('span',item.ready?'Verificado':'Pendiente','pill '+(item.ready?'validated':'pending')));
   card.append(row);
 }
 content.append(card);
 if(session.user.role==='abogado'){
   const act=div('card');
   append(act,element('h3','Diagnóstico sin escritura'),
     element('p','Las funciones Push, Pull, exportación global, enlace manual de UID y réplica de archivos permanecen bloqueadas. No ejecutar migraciones no auditadas sobre proyectos reales.','small muted'));
   act.append(button('Consultar diagnóstico limitado',()=>action(async()=>{
      const r=await api('/api/supabase/ping','POST',{});
      showNotice(r.reason,r.ok?'success':'error');
   }),'secondary'));
   content.append(act);
 }
}
