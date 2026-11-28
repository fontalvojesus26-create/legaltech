import{PARTY_ROLES,AMOUNT_STATES,PROFILE_CURRENCIES,normalizeCaseProfile}from '/case-profile.mjs';
const $=id=>document.getElementById(id);
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const stamp=t=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(t));
export function mountCaseProfile({getContext,notice,run,onSaved}){
 let selected=null,latest=null,pending=null;
 const fields=[];
 const option=(value,text)=>Object.assign(node('option',text),{value});
 for(const [value,text]of Object.entries(AMOUNT_STATES))$('profile-amount-state').append(option(value,text));
 for(const value of PROFILE_CURRENCIES)$('profile-currency').append(option(value,value));
 function amountVisibility(){const show=$('profile-amount-state').value==='determinada';$('profile-money').hidden=!show;$('profile-amount').required=show;}
 $('profile-amount-state').onchange=amountVisibility;
 function partyField(data={name:'',role:'demandante',role_note:''}){
  if(fields.length===40){notice('La ficha admite hasta 40 partes.',true);return;}
  const row=node('div','','profile-party'),id=crypto.randomUUID();
  const name=node('input'),role=node('select'),note=node('input');name.id='party-name-'+id;role.id='party-role-'+id;note.id='party-note-'+id;
  name.required=true;name.minLength=2;name.maxLength=250;name.value=data.name;
  note.maxLength=120;note.value=data.role_note;note.placeholder='Precisa el papel si eliges Otro';
  for(const [value,text]of Object.entries(PARTY_ROLES))role.append(option(value,text));role.value=data.role;
  for(const [text,input]of [['Nombre exacto de la parte',name],['Papel en el proceso',role],['Detalle del papel (obligatorio para Otro)',note]]){
   const box=node('div'),label=node('label',text);label.htmlFor=input.id;box.append(label,input);row.append(box);
  }
  const remove=node('button','Retirar parte de esta versión','secondary');remove.type='button';
  const entry={row,name,role,note};fields.push(entry);
  remove.onclick=()=>{fields.splice(fields.indexOf(entry),1);row.remove();$('profile-party-count').textContent=fields.length+' de 40 partes';};
  role.onchange=()=>{note.required=role.value==='otro';};role.onchange();row.append(remove);$('profile-parties').append(row);
  $('profile-party-count').textContent=fields.length+' de 40 partes';
 }
 $('profile-add-party').onclick=()=>partyField();
 function snapshot(profile,container){
  const data=normalizeCaseProfile(profile),parties=node('ul','','profile-party-summary');
  for(const p of data.parties)parties.append(node('li',p.name+' · '+PARTY_ROLES[p.role]+(p.role_note?' · '+p.role_note:'')));
  container.append(parties);if(!data.parties.length)container.append(node('p','Sin partes registradas en esta versión.','small muted'));
  container.append(node('p',data.amount_status==='determinada'?'Cuantía · '+data.currency+' '+data.amount:'Cuantía · '+AMOUNT_STATES[data.amount_status]));
 }
 function reset(){
  selected=null;latest=null;pending=null;fields.length=0;$('profile-form').reset();
  for(const id of ['profile-parties','profile-current','profile-history'])$(id).replaceChildren();
  $('profile-party-count').textContent='0 de 40 partes';amountVisibility();
 }
 $('profile-form').onsubmit=event=>{
  event.preventDefault();run(async check=>{
   if(!selected)return;
   const caseId=selected.case_id,status=$('profile-amount-state').value;
   const profile=normalizeCaseProfile({parties:fields.map(f=>({name:f.name.value,role:f.role.value,role_note:f.note.value})),
    amount_status:status,amount:status==='determinada'?$('profile-amount').value.trim():null,currency:status==='determinada'?$('profile-currency').value:null});
   const data={case_id:caseId,previous_id:latest?.id||null,fingerprint:selected.fingerprint,profile,
    locator:$('profile-locator').value.trim(),note:$('profile-note').value.trim(),confirm:$('profile-confirm').checked};
   const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
   await getContext().client.caseProfile('save',{...data,request_id:pending.id});if(!check())return;
   await onSaved(caseId,check);if(check())notice('Ficha de partes y cuantía guardada con su fuente e historial.');
  });
 };
 return{reset,async load(caseInfo,check){
  const data=await getContext().client.caseProfile('get',{case_id:caseInfo.case_id});if(!check())return;
  reset();selected=caseInfo;latest=data.versions[0]||null;
  if(latest){
   const profile=normalizeCaseProfile(latest.profile);for(const p of profile.parties)partyField(p);
   $('profile-amount-state').value=profile.amount_status;$('profile-amount').value=profile.amount||'';$('profile-currency').value=profile.currency||'COP';
   $('profile-current').append(node('p','Versión '+latest.revision+' · '+latest.actor_name+' · '+stamp(latest.created_at),'small muted'));
   snapshot(profile,$('profile-current'));
   if(latest.source_fingerprint!==caseInfo.fingerprint)$('profile-current').append(node('p','Los datos del expediente cambiaron desde esta ficha. Revisa su fuente antes de guardar una nueva versión.','small muted'));
  }else $('profile-current').append(node('p','Todavía no se han registrado partes ni cuantía en esta ficha.','muted'));
  for(const v of data.versions){
   const entry=node('article','','item');entry.append(node('h3','Ficha · versión '+v.revision),node('p',v.actor_name+' · '+stamp(v.created_at),'small muted'));
   snapshot(v.profile,entry);entry.append(node('p','Fuente · '+v.locator),node('p',v.note));$('profile-history').append(entry);
  }
  if(!data.versions.length)$('profile-history').append(node('p','Las versiones guardadas aparecerán aquí.','muted'));
  amountVisibility();
 }};
}
