const $=id=>document.getElementById(id);
const node=(tag,text,cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const date=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});

function duration(ms){
 const seconds=Math.floor(ms/1000);
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function mountTimeTracking({getContext,notice}){
 let active=null,observedAt=0,clock=null,page=0,epoch=0,busy=false,startRequest=null;
 const canTrack=()=>getContext().client?.authenticated&&getContext().staff?.active&&
  ['abogado','auxiliar','secretaria'].includes(getContext().staff.role);
 const canTeam=()=>getContext().access?.is_admin===true;
 const call=(action,data)=>getContext().client.trackTime(action,data);

 function tick(){
  const total=active?active.elapsed_ms+(active.status==='running'?performance.now()-observedAt:0):0;
  const time=duration(total);
  $('time-counter').textContent=time;
  $('time-shortcut').textContent=active?(active.status==='paused'?'En pausa · ':'Tiempo · ')+time:'Cronómetro';
 }
 function setActive(entry){
  active=entry?.status==='finished'?null:entry;
  observedAt=performance.now();
  clearInterval(clock);clock=null;
  $('time-active').hidden=!active;
  $('time-form').hidden=Boolean(active);
  if(active){
   const matter=getContext().cases.find(c=>c.id===active.case_id);
   $('time-activity-label').textContent=active.activity||'Expediente fuera de tu acceso actual';
   $('time-active-detail').textContent=[matter?.title,active.status==='running'?'En marcha':'En pausa',active.billable?'Facturable':'No facturable'].filter(Boolean).join(' · ');
   $('time-pause').hidden=active.status!=='running';
   $('time-resume').hidden=active.status!=='paused'||!active.case_id;
   if(active.status==='running')clock=setInterval(tick,1000);
  }else for(const id of ['time-activity-label','time-active-detail'])$(id).textContent='';
  tick();
 }
 async function work(fn){
  if(busy||!canTrack())return;
  const current=epoch;
  const check=()=>current===epoch&&canTrack();
  busy=true;$('times-panel').setAttribute('aria-busy','true');
  for(const control of document.querySelectorAll('[data-view="times"] button,#time-team'))control.disabled=true;
  try{await fn(check);}
  catch(error){if(check())notice(error.message,true);}
  finally{
   if(current===epoch){
    busy=false;$('times-panel').removeAttribute('aria-busy');
    for(const control of document.querySelectorAll('[data-view="times"] button,#time-team'))control.disabled=false;
   }
  }
 }
 async function history(check,targetPage=page){
  const team=canTeam()&&$('time-team').checked;
  const rows=await call('history',{page:targetPage,team});
  if(!check())return;
  page=targetPage;
  const list=$('time-history');
  list.replaceChildren();
  for(const row of rows.slice(0,20)){
   const item=node('article','','item');
   item.append(node('h3',row.activity),node('p',row.case_title+(team?' · '+row.staff_name:''),'small muted'),
    node('p',duration(row.elapsed_ms)+' · '+(row.billable?'Facturable':'No facturable')+' · '+date.format(new Date(row.finished_at)),'small'));
   list.append(item);
  }
  if(!rows.length)list.append(node('p','Todavía no hay registros en esta página.','empty-state'));
  $('time-page').textContent='Página '+(page+1);
  $('time-prev').hidden=page===0;
  $('time-next').hidden=rows.length<=20||page===999;
 }
 async function reload(check,includeHistory){
  const entry=await call('active');
  if(!check())return;
  setActive(entry);
  if(includeHistory||!$('times-panel').hidden)await history(check);
 }
 $('time-form').onsubmit=event=>{
  event.preventDefault();
  work(async check=>{
   const data={case_id:$('time-case').value,activity:$('time-activity').value.trim(),billable:$('time-billable').checked};
   const key=JSON.stringify(data);
   if(startRequest?.key!==key)startRequest={key,id:crypto.randomUUID()};
   const entry=await call('start',{...data,id:startRequest.id});
   if(!check())return;
   startRequest=null;
   $('time-form').reset();
   if(entry.status==='finished')await reload(check,true);
   else setActive(entry);
   notice('Cronómetro iniciado.');
  });
 };
 for(const action of ['pause','resume','finish']){
  $('time-'+action).onclick=()=>work(async check=>{
   if(!active)return;
   const entry=await call(action,{id:active.id,revision:active.revision});
   if(!check())return;
   setActive(entry);
   if(action==='finish'){
    await history(check,0);
    if(check())notice('Tiempo guardado en el historial.');
   }
  });
 }
 $('time-refresh').onclick=()=>work(check=>reload(check,true));
 $('time-prev').onclick=()=>work(check=>history(check,page-1));
 $('time-next').onclick=()=>work(check=>history(check,page+1));
 $('time-team').onchange=()=>work(check=>history(check,0));
 return {
  start(){
   $('time-shortcut').hidden=!canTrack();
   if(canTrack())work(check=>reload(check,false));
  },
  open(){
   const selected=$('time-case').value;
   const cases=getContext().cases||[];
   const options=cases.map(c=>Object.assign(node('option',c.title),{value:c.id}));
   $('time-case').replaceChildren(Object.assign(node('option','Selecciona un expediente'),{value:''}),...options);
   if(cases.some(c=>c.id===selected))$('time-case').value=selected;
   $('time-team-label').hidden=!canTeam();
   work(check=>reload(check,true));
  },
  reset(){
   epoch++;busy=false;page=0;startRequest=null;
   setActive(null);
   $('time-shortcut').hidden=true;
   $('time-form').reset();
   $('time-team').checked=false;
   $('time-history').replaceChildren();
  }
 };
}
