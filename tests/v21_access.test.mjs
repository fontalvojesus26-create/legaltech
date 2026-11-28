import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile}from 'node:fs/promises';
import {createPortalGate,setPortalAccess,requirePortalAccess,accessCsv,accessDateRange}from '../src/portal-access.mjs';
import {createRemoteClient}from '../src/remote-client.mjs';
import {canOpenWorkspaceView}from '../src/workspace-access.mjs';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey='sb_publishable_fake_test';
const uid='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const body='<main id="login-form">'+'.'.repeat(1100)+'</main>';
const open={event_id:id,user_id:uid,email:'qa@example.invalid',expires_at:new Date(Date.now()+600000).toISOString(),body_html:body};
const response=(v,status=200)=>({ok:status<300,status,json:async()=>v});
test('puerta: verifica contraseña y autorización del servidor, registra antes de entregar y cierra solo su sesión',async()=>{
 const calls=[];const f=async(u,o)=>{calls.push({u,o});return response(u.includes('/token?')?{access_token:'fake.jwt.token',user:{id:uid}}:u.includes('/rpc/')?open:{});};
 const result=await createPortalGate({url,publishableKey},f).open(' qa@example.invalid ','clave-ficticia');
 assert.equal(result.event_id,id);assert.equal(requirePortalAccess(uid).event_id,id);
 assert.equal(calls.length,3);assert.equal(calls[2].u,url+'/auth/v1/logout?scope=local');
 assert.deepEqual(JSON.parse(calls[1].o.body),{});assert.equal(calls[1].o.headers.Authorization,'Bearer fake.jwt.token');
 assert.throws(()=>requirePortalAccess(id),/misma cuenta/);
});
test('puerta: un error de autorización no entrega portada y limpia la sesión obtenida',async()=>{
 const calls=[];const f=async(u)=>{calls.push(u);return u.includes('/token?')?response({access_token:'fake.jwt.token',user:{id:uid}}):u.includes('/rpc/')?response({message:'denied'},403):response({});};
 await assert.rejects(createPortalGate({url,publishableKey},f).open('qa@example.invalid','clave-ficticia'),/acceso vigente/);
 assert.match(calls.at(-1),/logout\?scope=local/);
 assert.throws(()=>createPortalGate({url:'https://otro.supabase.co',publishableKey}),/Configuración/);
 setPortalAccess({...open,expires_at:'2000-01-01T00:00:00Z'});assert.throws(()=>requirePortalAccess(),/venció/);
});
test('reporte: fechas inclusivas de Bogotá y CSV protegen fórmulas sin perder comillas',()=>{
 assert.deepEqual(accessDateRange('2026-10-30','2026-10-30'),{from:'2026-10-30T00:00:00-05:00',until:'2026-10-31T05:00:00.000Z'});
 for(const dates of [['2026-02-30','2026-03-01'],['2026-10-31','2026-10-30'],['2026-01-01','2026-10-30']])assert.throws(()=>accessDateRange(...dates));
 const csv=accessCsv([{display_name:'  =HYPERLINK("falso")',email:'qa@example.invalid',stage:'portal_open'}]);
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"\'  =HYPERLINK(""falso"")"'));assert.match(csv,/No disponible/);
 assert.equal(canOpenWorkspaceView({active:true,role:'abogado'},{is_admin:false},'access'),false);
 assert.equal(canOpenWorkspaceView({active:true,role:'abogado'},{is_admin:true},'access'),true);
 assert.equal(canOpenWorkspaceView({active:true,role:'marketing'},{marketing:true},'access'),false);
});
test('acceso interno: el registro de la segunda capa se confirma antes de consultar personal',async()=>{
 setPortalAccess(open);const calls=[];
 const jwt=aal=>'head.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
 const f=async(u,o)=>{calls.push({u,o});
  if(u.includes('/token?'))return response({access_token:jwt('aal1'),user:{id:uid}});
  if(u.endsWith('/user'))return response({id:uid,email:open.email,factors:[{id:'factor',factor_type:'totp',status:'verified'}]});
  if(u.endsWith('/challenge'))return response({id:'challenge'});
  if(u.endsWith('/verify'))return response({access_token:jwt('aal2')});
  if(u.endsWith('/rpc/lt21_enter_workspace'))return response({event_id:id,user_id:uid});
  if(u.includes('/lt6_staff?'))return response([{user_id:uid,role:'abogado',active:true}]);
  if(u.endsWith('/rpc/lt21_access_report'))return response([]);
  return response({},404);
 };
 const c=createRemoteClient({url,publishableKey,portalGateRequired:true},f);
 await c.signIn(open.email,'clave-ficticia');await c.verifyMfa('123456');
 const entry=calls.findIndex(v=>v.u.endsWith('/rpc/lt21_enter_workspace')),staff=calls.findIndex(v=>v.u.includes('/lt6_staff?'));
 assert.ok(entry>0&&entry<staff);assert.deepEqual(JSON.parse(calls[entry].o.body),{p_portal_event:id});
 assert.deepEqual(await c.listAccessEvents({...accessDateRange('2026-10-30','2026-10-30')}),[]);
 await assert.rejects(c.listAccessEvents({from:'bad',until:'bad'}),/Filtros/);
});
test('sitio publicado: ambas rutas HTML solo contienen la puerta, sin formularios internos',async()=>{
 for(const name of ['index.html','supabase.html']){const html=await readFile(new URL('../dist/'+name,import.meta.url),'utf8');assert.match(html,/id="gate-form"/);assert.doesNotMatch(html,/id="(?:login-form|workspace|mfa-form)"/);}
 const app=await readFile(new URL('../public/portal-gate.js',import.meta.url),'utf8');assert.doesNotMatch(app,/localStorage|sessionStorage/);
});
