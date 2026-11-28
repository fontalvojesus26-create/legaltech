import {createClientOnboarding,readPrivateLink}from '/client-onboarding.mjs';
const $=id=>document.getElementById(id);let link,client,busy=false;
const notice=(text,error=false)=>{const e=$('ob-notice');e.textContent=text;e.className=error?'error':'success';};
function passwordClear(){for(const id of ['ob-password','ob-confirm','ob-code'])$(id).value='';}
function stage(name){for(const [id,step]of [['ob-start','link'],['ob-mfa','mfa'],['ob-password-section','password'],['ob-finalize','finalize'],['ob-done','done']])$(id).hidden=name!==step;$('ob-cancel').hidden=['link','done'].includes(name);for(const id of ['link','password','done'])$('ob-step-'+id).removeAttribute('aria-current');$('ob-step-'+(name==='mfa'?'link':name==='finalize'?'password':name)).setAttribute('aria-current','step');}
async function safe(fn){if(busy)return;busy=true;for(const b of document.querySelectorAll('button'))b.disabled=true;try{await fn();}catch(e){notice(e.message,true);}finally{busy=false;for(const b of document.querySelectorAll('button'))b.disabled=false;if(!link)$('ob-verify').disabled=true;}}
try{link=readPrivateLink(location.hash);}catch(e){notice(e.message,true);}
// Remove the bearer secret from the address/history before any requests.
history.replaceState(null,'',location.pathname);
try{const r=await fetch('/public-config.json',{cache:'no-store'});if(!r.ok)throw Error('No se pudo cargar el servicio de acceso.');client=createClientOnboarding(await r.json());if(link)$('ob-verify').disabled=false;}catch(e){notice(e.message,true);link=null;}
$('ob-verify').addEventListener('click',()=>safe(async()=>{if(!link||!client)return;const value=await client.verifyLink(link);link=null;$('ob-identity').textContent='Cuenta: '+value.email;stage(value.requiresMfa?'mfa':'password');notice('Enlace verificado. Continúa con tu acceso.');}));
$('ob-mfa-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{const code=$('ob-code').value;$('ob-code').value='';await client.verifyMfa(code);stage('password');notice('Autenticador verificado.');});});
$('ob-password-form').addEventListener('submit',e=>{e.preventDefault();safe(async()=>{try{await client.savePassword($('ob-password').value,$('ob-confirm').value);}finally{passwordClear();}stage('finalize');notice('Contraseña guardada. Finaliza para completar tu acceso.');});});
$('ob-finish').addEventListener('click',()=>safe(async()=>{await client.finish();passwordClear();stage('done');notice('Acceso completado y sesiones cerradas.');}));
$('ob-cancel').addEventListener('click',()=>safe(async()=>{passwordClear();await client.cancel();stage('link');link=null;notice('Verificación cerrada. Si deseas continuar, solicita un nuevo enlace.');}));
addEventListener('pagehide',passwordClear);
