const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const kinds={candidato:'Por clasificar',sentencia:'Sentencia',auto:'Auto',notificacion:'Notificación'};
const matches={pendiente_cotejo:'Correspondencia pendiente',radicado_coincide:'Corresponde al expediente'};
const date=value=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(value));
export function classificationPanel({documentId,getContext,run,onSaved,notice}){
 const box=node('details','','detail'),content=node('div');box.append(node('summary','Clasificación, correspondencia e historial'),content);let loaded=false;
 async function load(check){
  const data=await getContext().client.documentClassification('get',{document_id:documentId});if(!check())return;
  loaded=true;content.replaceChildren();const d=data.document;
  content.append(node('p','Tipo registrado: '+kinds[d.document_kind]+' · '+matches[d.match_status],'small'),node('p','El cambio conserva el PDF original y su huella. Clasificar y confirmar correspondencia no registra un cotejo jurídico ni una ficha de decisión.','small muted'));
  if(!data.can_classify)content.append(node('p','La clasificación está bloqueada cuando la sentencia ya está habilitada para cotejo, hay revisiones guardadas o falta un archivo disponible. Para una sentencia, registre las observaciones en el cotejo del expediente.','small muted'));
  if(data.can_classify&&getContext().staff?.role==='abogado'){
   const form=node('form'),kind=node('select'),match=node('select'),locator=node('input'),note=node('textarea'),confirm=node('input'),download=node('button','Descargar y verificar PDF','secondary'),save=node('button','Guardar clasificación');
   for(const [value,label]of Object.entries(kinds)){const option=node('option',label);option.value=value;kind.append(option);}kind.value=d.document_kind;
   for(const [value,label]of Object.entries(matches)){const option=node('option',label);option.value=value;if(value==='radicado_coincide'&&!data.docket_consistent)option.disabled=true;match.append(option);}match.value=d.match_status;
   if(!data.docket_consistent)form.append(node('p','El radicado de origen requiere contraste con el registro. La correspondencia debe permanecer pendiente.','warning small'));
   locator.required=true;locator.minLength=2;locator.maxLength=300;note.required=true;note.minLength=10;note.maxLength=2000;
   for(const [key,label,input]of [['kind','Tipo de documento',kind],['match','Correspondencia con el expediente',match],['locator','Páginas y apartado revisados',locator],['note','Constancia y motivo de la clasificación',note]]){
    input.id='classification-'+key+'-'+documentId;const labelNode=node('label',label);labelNode.htmlFor=input.id;form.append(labelNode,input);
   }
   confirm.type='checkbox';confirm.required=true;confirm.className='check-input';confirm.id='classification-confirm-'+documentId;const label=node('label');label.htmlFor=confirm.id;label.append(confirm,document.createTextNode(' He abierto el PDF original y la clasificación y el estado de correspondencia reflejan mi revisión.'));
   const hint=node('p','Descarga y verifica este PDF antes de registrar la clasificación. Una sentencia con correspondencia confirmada se revisa después mediante el cotejo del expediente.','small muted');download.type='button';save.type='submit';save.dataset.unavailable='true';save.disabled=true;let verified=false,pending=null;
   download.onclick=()=>run(async check=>{const result=await getContext().client.downloadImportedJudgment(d);if(!check())return;const url=URL.createObjectURL(result.blob),link=node('a');link.href=url;link.download=d.source_docket+'-'+d.id+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);verified=true;delete save.dataset.unavailable;hint.textContent='Tamaño, formato PDF y huella digital verificados. Abre el archivo y completa la constancia.';notice('PDF verificado y descargado.');});
   form.onsubmit=event=>{event.preventDefault();if(!verified||!confirm.checked)return;run(async check=>{
    const fields={document_id:documentId,previous_id:data.versions[0]?.id??null,fingerprint:data.fingerprint,document_kind:kind.value,match_status:match.value,locator:locator.value.trim(),note:note.value.trim(),confirm:true};
    const signature=JSON.stringify(fields);if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
    await getContext().client.documentClassification('save',{...fields,request_id:pending.id});if(!check())return;
    notice('Clasificación guardada con autor, fecha, huella e historial. El cotejo jurídico conserva su estado pendiente.');await onSaved(check);
   });};
   form.append(label,download,hint,save);content.append(form);
  }else if(data.can_classify)content.append(node('p','El guardado requiere una cuenta de administrador con rol de abogado.','small muted'));
  const history=node('div','','list');history.append(node('h4','Historial de clasificación'));
  for(const item of data.versions){const entry=node('article','','item');entry.append(node('strong','Versión '+item.revision+' · '+item.actor_name),node('p',date(item.created_at),'small muted'),node('p',kinds[item.before_kind]+' → '+kinds[item.document_kind]+' · '+matches[item.before_match]+' → '+matches[item.match_status],'small'),node('p','Páginas o apartado: '+item.locator,'small'),node('p',item.note,'small'),node('p','SHA-256 · '+item.expected_sha256,'small muted'));history.append(entry);}
  if(!data.versions.length)history.append(node('p','No hay cambios de clasificación guardados.','small muted'));content.append(history);
 }
 box.ontoggle=()=>{if(box.open&&!loaded)run(load);};return box;
}
