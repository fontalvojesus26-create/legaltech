import {chatAudience,chatMessagePage,mergeChatMessages}from '/case-chat.mjs';
import {icon}from '/ui-icons.mjs';
export function mountCaseChat({getContext,notice}){
 const $=id=>document.getElementById(id);let page=0,epoch=0,thread=null,messages=[],timer=null,busy=false,pending=null,older=false,newer=false,historyPage=0,historyMore=false,createRequest=null;
 const text=(tag,value,cls='')=>{const e=document.createElement(tag);e.textContent=String(value??'');if(cls)e.className=cls;return e;};
 const option=(value,label)=>{const e=text('option',label);e.value=value;return e;};
 const date=v=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v));
 const active=()=>getContext().staff&&getContext().staff.role!=='marketing'&&!$('case-chat').hidden;
 const draft=()=>Boolean(pending||$('ch-body').value.trim()||$('ch-file').files.length);
 function cleanComposer(){pending=null;$('ch-body').value='';$('ch-file').value='';$('ch-selected-file').textContent='PDF, TXT, PNG o JPG · hasta 5 MiB';$('ch-share').checked=false;$('ch-body').disabled=false;$('ch-file').disabled=false;$('ch-send').textContent='Enviar mensaje';}
 function clearThread(){thread=null;messages=[];pending=null;$('ch-detail').hidden=true;$('ch-placeholder').hidden=false;$('ch-inspector').hidden=true;$('ch-info-toggle').setAttribute('aria-expanded','false');$('ch-messages').replaceChildren();$('ch-members').replaceChildren();$('ch-history').replaceChildren();$('ch-candidate').replaceChildren();cleanComposer();}
 function reset(){epoch++;clearInterval(timer);timer=null;page=0;clearThread();for(const id of ['ch-list','ch-account-list','ch-case','ch-create-case','ch-account-client'])$(id).replaceChildren();for(const id of ['ch-create-title','ch-member-note','ch-close-note','ch-account-email','ch-account-name','ch-account-note'])$(id).value='';$('ch-title').textContent='';$('ch-audience').textContent='';$('ch-status').textContent='';$('ch-live').textContent='';}
 async function safe(fn){try{await fn();}catch(error){notice(error.message,true);}}
 async function list(){
  const e=epoch,client=getContext().client,selectedCase=$('ch-case').value,selectedPage=page;const rows=await client.listChats({caseId:selectedCase||null,page:selectedPage});if(e!==epoch||getContext().client!==client||selectedCase!==$('ch-case').value||selectedPage!==page)return;
  $('ch-list').replaceChildren();for(const t of rows.slice(0,20)){const b=text('button',t.title,'chat-thread secondary');b.append(text('span',(t.kind==='cliente'?'Compartida con cliente':'Interna')+(t.closed?' · Cerrada':'')+(Number(t.unread_count)?' · '+t.unread_count+' sin abrir':''),'small muted'));b.classList.toggle('active',thread?.thread.id===t.id);b.addEventListener('click',()=>safe(()=>select(t.id)));$('ch-list').append(b);}
  if(!rows.length)$('ch-list').append(text('p','No hay conversaciones visibles para estos filtros.','muted'));
  $('ch-page').textContent='Página '+(page+1);$('ch-prev').disabled=page===0;$('ch-next').disabled=rows.length<=20;
 }
 function renderMembers(){
  $('ch-members').replaceChildren();for(const m of thread.members){const label=m.display_name+' · '+m.role+(m.last_read_at?' · Abrió hasta el mensaje '+m.last_seq+' ('+date(m.last_read_at)+')':' · Sin apertura registrada');$('ch-members').append(text('li',label));}
 }
 function renderThread(){
  const t=thread.thread;$('ch-detail').hidden=false;$('ch-placeholder').hidden=true;$('ch-title').textContent=t.title;$('ch-audience').textContent=chatAudience(t);
  $('ch-status').textContent=t.closed?'Conversación cerrada · historial disponible':'Conversación abierta';
  $('ch-management').hidden=!thread.can_manage;$('ch-composer').hidden=!thread.can_send;$('ch-share-label').hidden=t.kind!=='cliente'||getContext().staff.role==='cliente';
  $('ch-close-button').textContent=t.closed?'Reabrir conversación':'Cerrar conversación';renderMembers();
 }
 function renderMessages({preserve=false,prepend=false,toBottom=false}={}){
  const target=$('ch-messages'),oldTop=target.scrollTop,oldHeight=target.scrollHeight,nearBottom=oldHeight-oldTop-target.clientHeight<90;let day=null;
  target.replaceChildren();for(const m of messages){const key=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date(m.created_at));if(key!==day){const d=text('div',new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'long',timeZone:'America/Bogota'}).format(new Date(m.created_at)),'chat-day-label');target.append(d);day=key;}const item=text('article','','chat-message');item.classList.toggle('mine',m.created_by===getContext().staff.user_id);
   item.append(text('div',m.sender_name+' · '+m.sender_role,'chat-sender'),text('p',m.body,'chat-body'));
   if(m.file_id){const b=text('button','Descargar '+(m.filename||'adjunto'),'secondary');b.type='button';b.addEventListener('click',()=>safe(async()=>{const client=getContext().client,e=epoch;const file=await client.downloadChatFile({threadId:m.thread_id,fileId:m.file_id});if(e!==epoch||getContext().client!==client)return;const url=URL.createObjectURL(file.blob),a=document.createElement('a');a.href=url;a.download=file.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Adjunto descargado con tamaño y huella comprobados.');}));item.append(b);}
   const own=m.created_by===getContext().staff.user_id,opened=own&&thread?.members.some(p=>p.user_id!==m.created_by&&Number(p.last_seq)>=m.seq);item.append(text('div',new Intl.DateTimeFormat('es-CO',{hour:'2-digit',minute:'2-digit',timeZone:'America/Bogota'}).format(new Date(m.created_at))+(own?' · '+(opened?'Abierto':'Enviado'):''),'chat-message-meta'));target.append(item);
  }
  if(!messages.length)$('ch-messages').append(text('p','Aún no hay mensajes en esta conversación.','muted'));
  $('ch-older').disabled=!older;$('ch-newer').hidden=!newer;
  if(prepend)target.scrollTop=oldTop+target.scrollHeight-oldHeight;else if(toBottom||!preserve||nearBottom)target.scrollTop=target.scrollHeight;else target.scrollTop=oldTop;
 }
 async function markRead(){if(!active()||!thread||!messages.length)return;const last=messages.at(-1);await getContext().client.markChatRead({threadId:thread.thread.id,seq:last.seq});}
 async function select(id){
  if(busy)return;if(draft()){notice('Hay un mensaje sin terminar. Envíalo o usa «Descartar borrador» antes de cambiar de conversación.',true);return;}
  const e=++epoch,client=getContext().client;busy=true;
  try{const [info,rows]=await Promise.all([client.getChat(id),client.listChatMessages({threadId:id})]);if(e!==epoch||getContext().client!==client)return;
   clearThread();thread=info;const chunk=chatMessagePage(rows);messages=chunk.messages;older=chunk.hasMore;newer=false;historyPage=0;renderThread();renderMessages();await markRead();await list();
   if(info.can_manage)await candidates();
  }catch(error){if(e===epoch){clearThread();notice(error.message,true);}}finally{busy=false;}
 }
 async function candidates(){if(!thread?.can_manage)return;const e=epoch,id=thread.thread.id,rows=await getContext().client.listChatCandidates(id);if(e!==epoch||thread?.thread.id!==id)return;
  $('ch-candidate').replaceChildren(option('','Selecciona una persona autorizada'));for(const r of rows)$('ch-candidate').append(option(r.user_id,r.display_name+' · '+r.role+' · '+(r.active?'Ya participa':'Sin acceso')+' · '+r.email));
 }
 async function refreshThread({olderPage=false}={}){
  if(busy||!thread)return;busy=true;const e=epoch,id=thread.thread.id,client=getContext().client;
  try{const info=await client.getChat(id);const args={threadId:id,...(olderPage?{before:messages[0]?.seq||null}:{after:messages.at(-1)?.seq??0})};const rows=await client.listChatMessages(args);
   if(e!==epoch||getContext().client!==client)return;thread=info;const chunk=chatMessagePage(rows,{after:!olderPage});messages=mergeChatMessages(messages,chunk.messages);if(olderPage)older=chunk.hasMore;else newer=chunk.hasMore;
   renderThread();renderMessages({preserve:true,prepend:olderPage});await markRead();await list();
  }catch(error){if(e===epoch){clearThread();notice(error.message,true);}}finally{busy=false;}
 }
 async function history(){if(!thread?.can_manage)return;const e=epoch,id=thread.thread.id,rows=await getContext().client.listChatHistory(id,historyPage);if(e!==epoch||thread?.thread.id!==id)return;
  const names={created:'Conversación creada',member_added:'Participante habilitado',member_removed:'Participante retirado',closed:'Conversación cerrada',reopened:'Conversación reabierta'};
  $('ch-history').replaceChildren();for(const r of rows.slice(0,50)){const item=text('div','','item');item.append(text('b',names[r.action]||r.action),text('p',r.note),text('p',date(r.created_at)+' · Responsable: '+r.actor_id+(r.target_id?' · Participante: '+r.target_id:''),'small muted'));$('ch-history').append(item);}
  historyMore=rows.length>50;$('ch-history-prev').disabled=historyPage===0;$('ch-history-next').disabled=!historyMore;$('ch-history-page').textContent='Página '+(historyPage+1);
 }
 async function accounts(){const id=$('ch-account-client').value;if(!id)return;const e=epoch,rows=await getContext().client.listClientChatAccounts(id);if(e!==epoch)return;
  $('ch-account-list').replaceChildren();for(const a of rows)$('ch-account-list').append(text('p',a.display_name+' · '+a.email+' · '+(a.active?'Habilitada':'Desactivada')));if(!rows.length)$('ch-account-list').append(text('p','Este cliente no tiene cuentas vinculadas.','muted'));
 }
 $('ch-filter').addEventListener('submit',e=>{e.preventDefault();page=0;safe(list);});$('ch-prev').addEventListener('click',()=>{if(page>0){page--;safe(list);}});$('ch-next').addEventListener('click',()=>{page++;safe(list);});
 $('ch-kind').addEventListener('change',()=>{const shared=$('ch-kind').value==='cliente';$('ch-class').disabled=shared;$('ch-class').value=shared?'compartido':'trabajo';createRequest=null;});
 $('ch-create').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{if(draft())throw Error('Envía o descarta el mensaje pendiente antes de crear otra conversación.');const signature=JSON.stringify([$ ('ch-create-case').value,$('ch-kind').value,$('ch-class').value,$('ch-create-title').value.trim()]);if(createRequest?.signature!==signature)createRequest={signature,id:crypto.randomUUID()};const t=await getContext().client.createChat({caseId:$('ch-create-case').value,kind:$('ch-kind').value,classification:$('ch-class').value,title:$('ch-create-title').value,requestId:createRequest.id});$('ch-create-title').value='';createRequest=null;page=0;await list();await select(t.id);notice('Conversación creada. Agrega únicamente a los participantes autorizados.');});});
 $('ch-member-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{if(!thread?.can_manage)return;await getContext().client.changeChatMember({threadId:thread.thread.id,userId:$('ch-candidate').value,active:$('ch-member-action').value==='add',revision:thread.thread.revision,note:$('ch-member-note').value,confirmHistory:$('ch-history-confirm').checked});thread=await getContext().client.getChat(thread.thread.id);$('ch-member-note').value='';$('ch-history-confirm').checked=false;renderThread();await candidates();await list();notice('Participantes actualizados; los permisos se aplican en cada consulta.');});});
 $('ch-close-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{if(!thread?.can_manage)return;if(draft())throw Error('Envía o descarta el borrador antes de cerrar o reabrir la conversación.');await getContext().client.closeChat({threadId:thread.thread.id,closed:!thread.thread.closed,revision:thread.thread.revision,note:$('ch-close-note').value});thread=await getContext().client.getChat(thread.thread.id);$('ch-close-note').value='';renderThread();await list();});});
 $('ch-send-form').addEventListener('submit',e=>{e.preventDefault();if(busy||!thread?.can_send)return;safe(async()=>{
  if(thread.thread.kind==='cliente'&&getContext().staff.role!=='cliente'&&!$('ch-share').checked)throw Error('Confirma que el mensaje y el adjunto pueden compartirse con el cliente.');
  if(!pending){const file=$('ch-file').files[0]||null,body=$('ch-body').value.trim();if(!body&&!file)throw Error('Escribe un mensaje o elige un adjunto.');pending={threadId:thread.thread.id,body,file,fileId:file?crypto.randomUUID():null,requestId:crypto.randomUUID(),confirmShare:$('ch-share').checked};}
  const e=epoch,client=getContext().client;busy=true;$('ch-send').disabled=true;$('ch-body').disabled=true;$('ch-file').disabled=true;$('ch-discard').disabled=true;
  try{if(pending.file)await client.uploadChatFile({threadId:pending.threadId,fileId:pending.fileId,file:pending.file});const sent=await client.sendChatMessage(pending);if(e!==epoch||getContext().client!==client)return;messages=mergeChatMessages(messages,[sent]);cleanComposer();renderMessages();await markRead();await list();notice('Mensaje enviado y guardado en el historial.');}
  catch(error){if(e===epoch){$('ch-send').textContent='Reintentar el mismo envío';notice(error.message+' Puedes reintentar sin duplicar el mensaje o descartar el borrador.',true);}}
  finally{busy=false;$('ch-send').disabled=false;$('ch-discard').disabled=false;}
 });});
 $('ch-discard').addEventListener('click',()=>{if(busy)return;cleanComposer();notice('Borrador descartado. Los mensajes ya guardados permanecen en el historial.');});
 $('ch-info-toggle').addEventListener('click',()=>{if(!thread)return;const show=$('ch-inspector').hidden;$('ch-inspector').hidden=!show;$('ch-info-toggle').setAttribute('aria-expanded',String(show));});
 $('ch-info-close').addEventListener('click',()=>{$('ch-inspector').hidden=true;$('ch-info-toggle').setAttribute('aria-expanded','false');});
 $('ch-file').addEventListener('change',()=>{$('ch-selected-file').textContent=$('ch-file').files[0]?.name||'PDF, TXT, PNG o JPG · hasta 5 MiB';});
 $('ch-body').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!busy){e.preventDefault();$('ch-send-form').requestSubmit();}});
 $('ch-older').addEventListener('click',()=>safe(()=>refreshThread({olderPage:true})));$('ch-newer').addEventListener('click',()=>safe(()=>refreshThread()));$('ch-refresh').addEventListener('click',()=>safe(async()=>{if(thread)await refreshThread();else await list();}));
 $('ch-load-history').addEventListener('click',()=>{historyPage=0;safe(history);});$('ch-history-prev').addEventListener('click',()=>{if(historyPage>0){historyPage--;safe(history);}});$('ch-history-next').addEventListener('click',()=>{if(historyMore){historyPage++;safe(history);}});
 $('ch-account-client').addEventListener('change',()=>safe(accounts));
 $('ch-link-account').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{await getContext().client.linkClientChatAccount({clientId:$('ch-account-client').value,email:$('ch-account-email').value,displayName:$('ch-account-name').value,active:$('ch-account-active').checked,note:$('ch-account-note').value});$('ch-account-note').value='';await accounts();notice('Vinculación actualizada. Agrega la cuenta a la conversación compartida para habilitar su acceso al chat.');});});
 window.addEventListener('beforeunload',e=>{if(draft()){e.preventDefault();e.returnValue='';}});
 return {reset,async open(){
  const context=getContext();if(!context.staff||context.staff.role==='marketing')return;const e=epoch,client=context.client;
  try{const cases=await client.listChatCases();if(e!==epoch||getContext().client!==client)return;
   const selected=$('ch-case').value;$('ch-case').replaceChildren(option('','Todas las conversaciones'));$('ch-create-case').replaceChildren();for(const c of cases){$('ch-case').append(option(c.id,c.title));$('ch-create-case').append(option(c.id,c.title));}if(cases.some(c=>c.id===selected))$('ch-case').value=selected;
   $('ch-new-panel').hidden=context.staff.role!=='abogado';$('ch-account-panel').hidden=!context.access?.is_admin;
   const accountClient=$('ch-account-client').value;$('ch-account-client').replaceChildren();for(const c of context.clients)$('ch-account-client').append(option(c.id,c.display_name));if(context.clients.some(c=>c.id===accountClient))$('ch-account-client').value=accountClient;if(context.access?.is_admin)await accounts();
   $('ch-live').textContent='Actualización cada 15 segundos mientras esta sección esté abierta. Las aperturas registradas no acreditan lectura física ni notificación judicial.';
   page=0;await list();clearInterval(timer);timer=setInterval(()=>{if(active()&&!document.hidden&&!busy)safe(async()=>{if(thread)await refreshThread();else await list();});},15000);
  }catch(error){if(e===epoch)notice(error.message,true);}
 }};
}
