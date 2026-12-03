import {createPortalGate}from '/portal-access.mjs';
const form=document.getElementById('gate-form'),button=document.getElementById('gate-submit'),notice=document.getElementById('gate-notice');
form.addEventListener('submit',async e=>{
 e.preventDefault();button.disabled=true;notice.className='muted';notice.textContent='Verificando acceso y registrando apertura…';
 try{
  const r=await fetch('/public-config.json',{cache:'no-store'});if(!r.ok)throw Error('Portal temporalmente no disponible.');
  const gate=createPortalGate(await r.json());
  const data=await gate.open(document.getElementById('gate-email').value,document.getElementById('gate-password').value);
  document.getElementById('gate-password').value='';
  // Only the server-authenticated release can provide this generic application shell.
  const doc=new DOMParser().parseFromString(data.body_html,'text/html');
  for(const script of doc.querySelectorAll('script'))script.remove();
  if(!doc.getElementById('login-form')||!doc.getElementById('workspace'))throw Error('No fue posible cargar la portada.');
  const internalForm=doc.getElementById('login-form');
  const internalSubmit=internalForm.querySelector('button[type=submit]');
  if(!internalSubmit)throw Error('No fue posible cargar el formulario de acceso.');
  internalSubmit.disabled=true;
  internalForm.addEventListener('submit',event=>event.preventDefault(),{once:true});
  document.body.replaceChildren(...doc.body.childNodes);document.body.className='legaltech-ui';
  document.title='777 Legaltech · Mesa de trabajo';
  document.getElementById('email').value=data.email;
  // Do not move focus after the import: the person may already be typing their password.
  await import('/supabase-app.js');internalSubmit.disabled=false;
 }catch(error){
  const live=document.getElementById('gate-notice');
  if(live){live.className='error';live.textContent=error.name==='TimeoutError'?'La conexión tardó demasiado. Intenta de nuevo.':error.message;}
  else{document.body.replaceChildren();const p=document.createElement('p');p.textContent='No fue posible iniciar el portal. Recarga la página e ingresa nuevamente.';document.body.append(p);}
 }finally{const password=document.getElementById('gate-password');if(password)password.value='';button.disabled=false;}
});
