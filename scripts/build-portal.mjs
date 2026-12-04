import {mkdir,cp,copyFile,readFile,writeFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {productionProjectRef,projectOrigin} from '../src/portal-target.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const dest=path.join(root,'dist');
const version=JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version;
const stagingRef=process.env.LEGALTECH_STAGING_PROJECT_REF;
if(stagingRef!==undefined&&stagingRef===productionProjectRef)throw Error('Pruebas y producción requieren proyectos Supabase distintos');
const targetRef=stagingRef??productionProjectRef;
const origin=projectOrigin(targetRef);
const configPath=process.env.LEGALTECH_PUBLIC_CONFIG_FILE??path.join(root,'public/public-config.json');
const configText=await readFile(configPath).catch(error=>{
  if(error.code!=='ENOENT'||process.env.LEGALTECH_PUBLIC_CONFIG_FILE||stagingRef)throw error;
  return readFile(path.join(root,'public/public-config.example.json'));
});
const config=JSON.parse(configText);
const publicKey=typeof config?.publishableKey==='string'&&/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey);
const targetMatches=config?.url===origin&&config?.projectRef===targetRef;
if(!config||typeof config!=='object'||Array.isArray(config))throw Error('Configuración pública inválida');
for(const field of ['productionReady','portalGateRequired','chatPortalEnabled']){
  if(Object.hasOwn(config,field)&&typeof config[field]!=='boolean')throw Error('Configuración pública inválida');
}
for(const field of ['url','publishableKey','projectRef']){
  if(Object.hasOwn(config,field)&&typeof config[field]!=='string')throw Error('Configuración pública inválida');
}
if((stagingRef||config.url||config.publishableKey||config.projectRef||config.productionReady)&&(!publicKey||!targetMatches||config.portalGateRequired!==true)){
  throw Error('El proyecto, clave publicable y doble acceso deben corresponder al entorno seleccionado');
}
if(stagingRef&&config.productionReady!==true)throw Error('Habilite el portal solo después de configurar el proyecto de pruebas');
const policy=`default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; connect-src 'self' ${origin}; img-src 'self' blob: data:; base-uri 'none'; form-action 'self'`;
// The internal shell is delivered by an authenticated RPC, never by the static host.
const internal=await readFile(path.join(root,'public/supabase.html'),'utf8');
const body=internal.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1]?.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
if(!body||!body.includes('id="login-form"')||body.includes('$legaltech_shell$'))throw Error('Portada interna inválida');
// Rebuild the generated public directory from the allowlist, never from a previous release.
await rm(dest,{recursive:true,force:true});
await mkdir(dest,{recursive:true});
await mkdir(path.join(root,'build'),{recursive:true});
await writeFile(path.join(root,'build/portal-release.sql'),`BEGIN;\nINSERT INTO lt_private.lt21_portal_release(singleton,version,body_html)VALUES(true,'${version}',$legaltech_shell$${body}$legaltech_shell$)ON CONFLICT(singleton)DO UPDATE SET version=excluded.version,body_html=excluded.body_html,updated_at=clock_timestamp();\nCOMMIT;\n`);
let html=await readFile(path.join(root,'public/portal-gate.html'),'utf8');
html=html.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
await writeFile(path.join(dest,'index.html'),html);
await writeFile(path.join(dest,'supabase.html'),html);
await copyFile(path.join(root,'public/style.css'),path.join(dest,'style.css'));
await copyFile(path.join(root,'public/premium.css'),path.join(dest,'premium.css'));
await copyFile(path.join(root,'public/shell-ui.js'),path.join(dest,'shell-ui.js'));
await copyFile(path.join(root,'public/accounts-ui.js'),path.join(dest,'accounts-ui.js'));
// Publish only supported browser settings, not arbitrary values from the input file.
const publicConfig=Object.fromEntries(['url','publishableKey','projectRef','productionReady','portalGateRequired','chatPortalEnabled']
  .filter(key=>Object.hasOwn(config,key)).map(key=>[key,config[key]]));
await writeFile(path.join(dest,'public-config.json'),JSON.stringify(publicConfig,null,2)+'\n');
await copyFile(path.join(root,'public/legal-ui.js'),path.join(dest,'legal-ui.js'));
await copyFile(path.join(root,'public/import-ui.js'),path.join(dest,'import-ui.js'));
await copyFile(path.join(root,'public/task-ui.js'),path.join(dest,'task-ui.js'));
await copyFile(path.join(root,'public/writing-ui.js'),path.join(dest,'writing-ui.js'));
await copyFile(path.join(root,'public/portal-gate.js'),path.join(dest,'portal-gate.js'));
await copyFile(path.join(root,'public/access-ui.js'),path.join(dest,'access-ui.js'));
await copyFile(path.join(root,'public/chat-ui.js'),path.join(dest,'chat-ui.js'));
await copyFile(path.join(root,'public/assistant-ui.js'),path.join(dest,'assistant-ui.js'));
await copyFile(path.join(root,'public/marketing-ui.js'),path.join(dest,'marketing-ui.js'));
await copyFile(path.join(root,'public/agenda-ui.js'),path.join(dest,'agenda-ui.js'));
await copyFile(path.join(root,'public/document-ui.js'),path.join(dest,'document-ui.js'));
await copyFile(path.join(root,'public/document-ocr.js'),path.join(dest,'document-ocr.js'));
await cp(path.join(root,'public/vendor'),path.join(dest,'vendor'),{recursive:true});
for(const name of ['classification-ui.js','review-queue-ui.js','operations-ui.js','case-followup-ui.js','case-profile-ui.js','quality-ui.js','team-access-ui.js','staff-onboarding-ui.js','office-ui.js','times-ui.js','alerts-ui.js','term-ui.js','links-ui.js','onboarding-ui.js'])await copyFile(path.join(root,'public',name),path.join(dest,name));
let staffOnboarding=await readFile(path.join(root,'public/activar-equipo.html'),'utf8');
staffOnboarding=staffOnboarding.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
await writeFile(path.join(dest,'activar-equipo.html'),staffOnboarding);
let onboarding=await readFile(path.join(root,'public/acceso-cliente.html'),'utf8');onboarding=onboarding.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);await writeFile(path.join(dest,'acceso-cliente.html'),onboarding);
let js=await readFile(path.join(root,'public/supabase-app.js'),'utf8');
js=js.replace("fetch('/api/lt6-public-config'","fetch('/public-config.json'");
await writeFile(path.join(dest,'supabase-app.js'),js);
for(const name of ['case-profile.mjs','staff-onboarding.mjs','alert-center.mjs','term-calendar.mjs','judicial-closure-catalog.mjs','client-onboarding.mjs','ui-icons.mjs','case-chat.mjs','portal-access.mjs','writing-workshop.mjs','case-assistant.mjs','marketing-contact.mjs','workspace-access.mjs','remote-client.mjs','deadline-board.mjs','legal-reference.mjs','agenda-calendar.mjs'])await copyFile(path.join(root,'src',name),path.join(dest,name));
const pinnedTarget=(await readFile(path.join(root,'src/portal-target.mjs'),'utf8'))
  .replace('portalProjectRef = productionProjectRef;',`portalProjectRef = '${targetRef}';`);
if(!pinnedTarget.includes(`portalProjectRef = '${targetRef}';`))throw Error('No se pudo fijar el proyecto del portal');
await writeFile(path.join(dest,'portal-target.mjs'),pinnedTarget);
await writeFile(path.join(dest,'_headers'),`/*\n  Content-Security-Policy: ${policy}; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Cache-Control: no-store\n`);
console.log(`Portal v${version} preparado; portada interna en build/portal-release.sql (sin publicar como archivo estático).`);
