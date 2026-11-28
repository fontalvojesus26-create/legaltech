import {icon}from '/ui-icons.mjs';
export function mountClientAccounts({getContext,notice}){
 const $=id=>document.getElementById(id);let page=0,epoch=0;
 const text=(tag,value='',cls='')=>Object.assign(document.createElement(tag),{textContent:String(value??''),className:cls});
 const option=(id,name)=>Object.assign(text('option',name),{value:id});
 const can=()=>getContext().access?.is_admin===true;
 const safe=async fn=>{try{await fn();}catch(error){notice(error.message,true);}};
 function close(){epoch++;$('ac-edit-dialog').close();}
 function reset(){close();page=0;$('ac-list').replaceChildren();for(const id of ['ac-client','ac-link-client'])$(id).replaceChildren();for(const id of ['ac-link-email','ac-link-name','ac-link-note'])$(id).value='';}
 function fillClients(){for(const id of ['ac-client','ac-link-client']){const current=$(id).value;$(id).replaceChildren(option('',id==='ac-client'?'Todos los clientes':'Selecciona un cliente'));for(const c of getContext().clients)$(id).append(option(c.id,c.display_name));if(getContext().clients.some(c=>c.id===current))$(id).value=current;}}
 async function load(){
  if(!can())return;const generation=epoch,client=getContext().client,selected=$('ac-client').value,q=$('ac-query').value.trim(),currentPage=page;
  const rows=await client.listClientAccesses({clientId:selected||null,query:q,page});
  if(generation!==epoch||getContext().client!==client||!can()||selected!==$('ac-client').value||q!==$('ac-query').value.trim()||currentPage!==page)return;
  $('ac-list').replaceChildren();
  for(const row of rows.slice(0,20)){
   const item=text('article','','account-row'),avatar=text('span',row.display_name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(),'avatar'),info=text('div'),title=text('div','','row wrap');
   title.append(text('b',row.display_name),text('span',row.active?'Habilitado':'Desactivado','account-state'+(row.active?'':' off')));info.append(title,text('p',row.email),text('p',row.client_name+(row.test_account?' · Cuenta de prueba heredada':'')));
   const edit=text('button','Gestionar acceso','secondary');edit.type='button';edit.prepend(icon('accounts',14));
   edit.onclick=()=>{if(!can())return;$('ac-edit-name').textContent=row.display_name;$('ac-edit-email').textContent=row.email;$('ac-edit-active').checked=row.active;$('ac-edit-note').value='';Object.assign($('ac-edit-dialog').dataset,{userId:row.user_id,clientId:row.client_id,email:row.email,displayName:row.display_name});$('ac-edit-dialog').showModal();};
   item.append(avatar,info,edit);$('ac-list').append(item);
  }
  if(!rows.length)$('ac-list').append(text('p','No hay cuentas vinculadas para estos filtros. Prepara una invitación privada o vincula una cuenta verificada.','empty-state'));
  $('ac-page').textContent='Página '+(page+1)+' · '+Math.min(rows.length,20)+' cuentas';$('ac-prev').disabled=page===0;$('ac-next').disabled=rows.length<=20;
 }
 $('ac-search').onsubmit=event=>{event.preventDefault();page=0;safe(load);};$('ac-refresh').onclick=()=>{fillClients();safe(load);};$('ac-prev').onclick=()=>{if(page){page--;safe(load);}};$('ac-next').onclick=()=>{page++;safe(load);};
 $('ac-link-form').onsubmit=event=>{event.preventDefault();safe(async()=>{if(!can())return;const generation=epoch,client=getContext().client;await client.linkClientChatAccount({clientId:$('ac-link-client').value,email:$('ac-link-email').value,displayName:$('ac-link-name').value,active:true,note:$('ac-link-note').value});if(generation!==epoch||getContext().client!==client||!can())return;$('ac-link-note').value='';await load();notice('Cuenta verificada vinculada. Su participación en conversaciones se autoriza por separado.');});};
 $('ac-edit-close').onclick=()=>$('ac-edit-dialog').close();$('ac-edit-form').onsubmit=event=>{event.preventDefault();safe(async()=>{if(!can())return;const generation=epoch,client=getContext().client,d=$('ac-edit-dialog').dataset;await client.linkClientChatAccount({clientId:d.clientId,email:d.email,displayName:d.displayName,active:$('ac-edit-active').checked,note:$('ac-edit-note').value});if(generation!==epoch||getContext().client!==client||!can())return;$('ac-edit-dialog').close();await load();notice('Estado del acceso actualizado.');});};
 return{close,reset,async open(){if(!can())return;fillClients();page=0;await safe(load);}};
}
