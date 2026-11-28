import {accessDateRange,accessCsv}from '/portal-access.mjs';
export function mountAccessReport({getContext,notice}){
 const $=id=>document.getElementById(id);let rows=[],page=0,busy=false,filter=null,epoch=0;
 const label=stage=>stage==='portal_open'?'Portada · primera capa':'Mesa de trabajo · MFA';
 function reset(){epoch++;rows=[];page=0;filter=null;$('access-list').replaceChildren();$('access-download').disabled=true;}
 async function load(){
  const {client,access}=getContext();if(!access?.is_admin||busy)return;busy=true;const requestEpoch=epoch;
  for(const id of ['access-search-button','access-prev','access-next','access-download'])$(id).disabled=true;
  try{
   const result=await client.listAccessEvents({...filter,page});if(requestEpoch!==epoch||getContext().client!==client||!getContext().access?.is_admin)return;rows=result.slice(0,50);$('access-list').replaceChildren();
   for(const r of rows){const item=document.createElement('article');item.className='item';
    const title=document.createElement('h3');title.textContent=r.display_name+' · '+label(r.stage);
    const who=document.createElement('p');who.textContent=r.email+' · '+r.staff_role;
    const at=document.createElement('p');at.textContent=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'long',timeZone:'America/Bogota'}).format(new Date(r.occurred_at))+' · Bogotá';
    const ip=document.createElement('p');ip.textContent='IP de conexión: '+(r.ip||'No disponible');
    const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Datos del registro';
    const agent=document.createElement('p');agent.className='small muted';agent.textContent='Navegador declarado: '+(r.user_agent||'No disponible');
    const trace=document.createElement('p');trace.className='small muted';trace.textContent='Registro: '+r.id+' · UTC: '+r.occurred_at+(r.parent_id?' · Apertura de portada: '+r.parent_id:'');
    details.append(summary,agent,trace);item.append(title,who,at,ip,details);$('access-list').append(item);
   }
   if(!rows.length){const p=document.createElement('p');p.textContent='Sin ingresos registrados para estos filtros.';$('access-list').append(p);}
   $('access-page').textContent='Página '+(page+1)+' · '+rows.length+' ingresos';
   $('access-prev').disabled=page===0;$('access-next').disabled=result.length<=50;$('access-download').disabled=!rows.length;
  }catch(e){if(requestEpoch===epoch){rows=[];$('access-list').replaceChildren();notice(e.message,true);}}
  finally{busy=false;$('access-search-button').disabled=false;}
 }
 $('access-search').addEventListener('submit',e=>{e.preventDefault();if(busy)return;try{filter={...accessDateRange($('access-from').value,$('access-until').value),stage:$('access-stage').value||null};page=0;load();}catch(error){notice(error.message,true);}});
 $('access-prev').addEventListener('click',()=>{if(!busy&&page>0){page--;load();}});
 $('access-next').addEventListener('click',()=>{if(!busy){page++;load();}});
 $('access-download').addEventListener('click',()=>{if(!getContext().access?.is_admin||!rows.length||busy)return;const blob=new Blob([accessCsv(rows)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='777-accesos-pagina-'+(page+1)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Se descargaron los '+rows.length+' registros de esta página; las fechas del archivo están en UTC.');});
 return {reset,open(){if(!getContext().access?.is_admin||busy)return;reset();const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());$('access-from').value=today;$('access-until').value=today;$('access-stage').value='';filter={...accessDateRange(today,today),stage:null};load();}};
}
