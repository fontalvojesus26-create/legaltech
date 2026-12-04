import {createStaffOnboarding,readStaffLink,readPastedStaffLink}from '/staff-onboarding.mjs';
const $=id=>document.getElementById(id);
let flow,link,busy=false;
function notice(value,error=false){$('st-notice').textContent=value;$('st-notice').className=error?'error':'success';}
function step(name){for(const item of ['link','password','mfa','finish','done'])$('st-'+item).hidden=item!==name;}
async function work(fn){
 if(busy)return;
 busy=true;
 for(const control of document.querySelectorAll('input,button'))control.disabled=true;
 try{await fn();}
 catch(error){notice(error.message,true);}
 finally{
  busy=false;
  for(const control of document.querySelectorAll('input,button'))control.disabled=false;
 }
}
try{link=readStaffLink(location.search,location.hash);}catch{}
history.replaceState(null,'',location.pathname);
const pasteForm=$('st-paste-form'),pasteField=$('st-paste');
try{
 const response=await fetch('/public-config.json',{cache:'no-store'});
 if(!response.ok)throw Error('No está disponible la configuración del acceso.');
 flow=createStaffOnboarding(await response.json());
 if(!link){pasteForm.hidden=false;$('st-verify').hidden=true;}
 $('st-verify').disabled=!link;$('st-paste-submit').disabled=false;
}catch(error){notice(error.message,true);}
async function verifyInvitation(){
 try{
  const profile=await flow.verifyLink(link);link=null;pasteField.value='';
  $('st-identity').textContent=profile.display_name+' · '+profile.email;
  step('password');notice('Cuenta verificada.');
 }catch(error){link=null;pasteField.value='';pasteForm.hidden=false;$('st-verify').hidden=true;throw error;}
}
$('st-verify').onclick=()=>work(verifyInvitation);
pasteForm.onsubmit=event=>{
 event.preventDefault();
 if(!flow)return;
 work(async()=>{
  const pasted=pasteField.value;pasteField.value='';
  link=readPastedStaffLink(pasted,location.origin);
  await verifyInvitation();
 });
};
$('st-password-form').onsubmit=event=>{
 event.preventDefault();
 work(async()=>{
  await flow.savePassword($('st-password-value').value,$('st-password-confirm').value);
  $('st-password-value').value='';$('st-password-confirm').value='';
  const factor=await flow.prepareMfa();
  $('st-qr').replaceChildren();
  $('st-manual').hidden=factor.existing;
  if(!factor.existing){
   const qr=document.createElement('img');
   qr.alt='Código de configuración de tu autenticador';qr.width=220;qr.height=220;
   qr.src=factor.qrCode.startsWith('data:image/svg+xml')?factor.qrCode:'data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(factor.qrCode)));
   $('st-qr').append(qr);$('st-secret').textContent=factor.secret;
  }else $('st-mfa-instructions').textContent='Introduce el código de tu autenticador ya registrado.';
  step('mfa');notice('Contraseña guardada. Completa tu autenticador.');
 });
};
$('st-mfa-form').onsubmit=event=>{
 event.preventDefault();
 work(async()=>{
  await flow.verifyMfa($('st-code').value);
  $('st-code').value='';$('st-qr').replaceChildren();$('st-secret').textContent='';
  step('finish');notice('Autenticador verificado.');
 });
};
$('st-finish-button').onclick=()=>work(async()=>{
 await flow.finish();step('done');notice('Acceso activado.');
});
