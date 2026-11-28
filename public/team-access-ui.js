const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const roles={abogado:'Abogado',auxiliar:'Auxiliar',secretaria:'Secretaría',marketing:'Marketing'};
const stamp=value=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(value));

export function mountTeamAccess({getContext,notice}){
 let epoch=0,busy=false,page=0,historyPage=0,selected=null,pending=null;
 const allowed=()=>getContext().client?.authenticated&&getContext().access?.is_admin===true;
 const call=(action,data={})=>getContext().client.teamAccess(action,data);
 function controls(){
  for(const element of $('team-access-panel').querySelectorAll('button,input,textarea'))element.disabled=busy;
  for(const element of $('team-access-dialog').querySelectorAll('button,input,textarea'))element.disabled=busy;
  for(const button of $('team-access-list').querySelectorAll('[data-own]'))button.disabled=true;
 }
 async function work(fn){
  if(busy||!allowed())return;
  const generation=epoch,check=()=>generation===epoch&&allowed();
  busy=true;controls();
  try{await fn(check);}
  catch(error){if(check())notice(error.message,true);}
  finally{if(generation===epoch){busy=false;controls();}}
 }
 async function list(check){
  const rows=await call('list',{page});
  if(!check())return;
  $('team-access-list').replaceChildren();
  for(const row of rows.slice(0,20)){
   const item=node('article','','team-access-row'),info=node('div','','grow');
   info.append(node('h3',row.display_name),node('p',row.email),
    node('p',(row.administrator?'Administrador':roles[row.role])+' · '+(row.active?'Habilitado':'Desactivado')+(row.test_account?' · Cuenta de prueba':'')+(row.own_account?' · Tu cuenta':''),'small muted'),
    node('p',row.last_workspace_entry?'Último ingreso a la mesa de trabajo · '+stamp(row.last_workspace_entry):'Sin ingresos registrados a la mesa de trabajo.','small muted'));
   const manage=node('button',row.own_account?'Tu acceso está protegido':'Gestionar acceso','secondary');
   manage.type='button';
   if(row.own_account)manage.dataset.own='true';
   manage.onclick=()=>{
    selected=row;pending=null;
    $('team-access-person').textContent=row.display_name+' · '+row.email;
    $('team-access-active').checked=row.active;
    $('team-access-note').value='';$('team-access-confirm').checked=false;
    $('team-access-dialog').showModal();
   };
   item.append(info,manage);$('team-access-list').append(item);
  }
  if(!rows.length)$('team-access-list').append(node('p','No hay cuentas para esta página.','empty-state'));
  $('team-access-page').textContent='Página '+(page+1);
  $('team-access-prev').hidden=page===0;
  $('team-access-next').hidden=rows.length<=20||page===999;
  controls();
 }
 async function history(check){
  const rows=await call('history',{page:historyPage});
  if(!check())return;
  $('team-access-history').replaceChildren();
  for(const row of rows.slice(0,20)){
   const entry=node('article','','item');
   entry.append(node('h3',row.target_name+' · '+(row.active?'Acceso habilitado':'Acceso desactivado')),
    node('p',row.target_email+' · '+stamp(row.occurred_at),'small muted'),
    node('p','Responsable · '+row.actor_name+' · '+row.actor_email,'small'),node('p',row.note));
   $('team-access-history').append(entry);
  }
  if(!rows.length)$('team-access-history').append(node('p','Los cambios realizados desde este panel aparecerán aquí.','empty-state'));
  $('team-access-history-page').textContent='Página '+(historyPage+1);
  $('team-access-history-prev').hidden=historyPage===0;
  $('team-access-history-next').hidden=rows.length<=20||historyPage===999;
 }
 $('team-access-form').onsubmit=event=>{
  event.preventDefault();
  work(async check=>{
   if(!selected)return;
   const active=$('team-access-active').checked;
   if(active===selected.active)throw Error('Selecciona un estado diferente para guardar el cambio.');
   const data={user_id:selected.user_id,previous_active:selected.active,active,
    note:$('team-access-note').value.trim(),confirm:$('team-access-confirm').checked};
   const signature=JSON.stringify(data);
   if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
   await call('set_active',{...data,request_id:pending.id});
   if(!check())return;
   pending=null;selected=null;$('team-access-dialog').close();
   historyPage=0;await list(check);await history(check);
   if(check())notice('Cambio de acceso registrado con su constancia.');
  });
 };
 $('team-access-close').onclick=()=>{$('team-access-dialog').close();selected=null;pending=null;};
 $('team-access-refresh').onclick=()=>work(async check=>{await list(check);await history(check);});
 $('team-access-prev').onclick=()=>{page=Math.max(0,page-1);work(list);};
 $('team-access-next').onclick=()=>{page++;work(list);};
 $('team-access-history-prev').onclick=()=>{historyPage=Math.max(0,historyPage-1);work(history);};
 $('team-access-history-next').onclick=()=>{historyPage++;work(history);};
 return {
  open(){page=0;historyPage=0;work(async check=>{await list(check);await history(check);});},
  reset(){
   epoch++;busy=false;selected=null;pending=null;page=0;historyPage=0;
   $('team-access-dialog').close();$('team-access-form').reset();
   for(const id of ['team-access-list','team-access-history','team-access-person'])$(id).replaceChildren();
  }
 };
}
