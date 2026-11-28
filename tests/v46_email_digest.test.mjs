import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDigestHandler,renderDigest,digestLines}from '../supabase/functions/lt47-email-digest/handler.mjs';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',key='a'.repeat(64),resendKey='re_test_1234567890abcdef';
const logId='47000000-0000-4000-8000-000000000001',logId2='47000000-0000-4000-8000-000000000002';
const portalUrl='https://portal.example.invalid/';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const post=body=>new Request(url,{method:'POST',body:JSON.stringify(body)});

test('correo: solo conteos, sin nombres de procesos, y aviso de que no cierra términos',()=>{
 const m=renderDigest({name:'Abogada <b>Ficticia</b>',counts:{terminos_vencidos:1,terminos_proximos:3,dias_aviso:7,judicial_por_cotejar:2},portalUrl});
 assert.match(m.subject,/^Urgente/);
 assert.deepEqual(m.lines,['1 término vencido sin cerrar','3 términos vencen en los próximos 7 días','2 novedades judiciales por cotejar']);
 assert.ok(!m.html.includes('<b>Ficticia'));
 assert.match(m.text,/no cierra ni valida ningún término/);
 assert.deepEqual(digestLines({terminos_hoy:-4,tareas:'9'}).lines,[]);
});

test('correo: rechaza navegador, llave inválida y falta de proveedor antes de consultar',async()=>{
 let calls=0;const fetchFn=async()=>{calls++;throw Error('unexpected');};
 const h=createDigestHandler({url,serviceKey:'srv',resendKey,from:'x <a@b.c>',portalUrl,fetchFn});
 assert.equal((await h(new Request(url,{method:'POST',headers:{origin:'https://evil.example'},body:'{}'}))).status,403);
 assert.equal((await h(post({key:'corta'}))).status,400);
 assert.equal((await createDigestHandler({url,serviceKey:'srv',resendKey:'',from:'',portalUrl,fetchFn})(post({key}))).status,503);
 assert.equal(calls,0);
});

test('correo: envía a cada reservado, registra el resultado y libera los fallidos',async()=>{
 const records=[],mails=[];
 const h=createDigestHandler({url,serviceKey:'srv',resendKey,from:'777 <a@b.c>',portalUrl,fetchFn:async(uri,options)=>{
  const body=JSON.parse(options.body);
  if(uri.endsWith('/rpc/lt47_worker')){
   assert.equal(body.p_data.key,key);
   if(body.p_action==='claim')return json({day:'2026-11-29',items:[
    {log_id:logId,email:'uno@example.invalid',name:'Uno',counts:{terminos_hoy:1}},
    {log_id:logId2,email:'dos@example.invalid',name:'Dos',counts:{tareas:2,dias_aviso:7}}]});
   records.push(body.p_data);return json({recorded:true});
  }
  if(uri==='https://api.resend.com/emails'){
   mails.push(body);assert.equal(options.headers.Authorization,'Bearer '+resendKey);
   return body.to[0].startsWith('uno')?json({id:'msg_1'}):json({message:'limit'},429);
  }
  throw Error('unexpected '+uri);
 }});
 const r=await h(post({key}));
 assert.deepEqual(await r.json(),{day:'2026-11-29',sent:1,failed:1});
 assert.equal(mails.length,2);
 assert.ok(mails.every(m=>!/expediente|radicado/i.test(m.text)));
 assert.deepEqual(records.map(x=>[x.log_id,x.status,x.error_code||x.provider_id]),[[logId,'enviado','msg_1'],[logId2,'fallido','limite_proveedor']]);
});

test('correo: un rechazo del servidor no envía nada',async()=>{
 let mails=0;
 const h=createDigestHandler({url,serviceKey:'srv',resendKey,from:'a <a@b.c>',portalUrl,fetchFn:async uri=>{
  if(uri.endsWith('/rpc/lt47_worker'))return json({message:'Llave inválida'},403);mails++;return json({});
 }});
 assert.equal((await h(post({key}))).status,403);assert.equal(mails,0);
});

test('migración v0.46: worker solo para servidor con llave de Vault y sin datos del proceso en el correo',async()=>{
 const sql=await readFile(new URL('../supabase/migrations/20261128234507_legaltech_v046_email_digest.sql',import.meta.url),'utf8');
 assert.ok(sql.includes("coalesce(auth.jwt()->>'role','')<>'service_role'"));
 assert.match(sql,/vault\.decrypted_secrets/);
 assert.match(sql,/UNIQUE\(user_id,sent_on\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION lt_private\.lt47_worker\(text,jsonb\),public\.lt47_worker\(text,jsonb\)TO service_role;/);
 assert.ok(!/TO authenticated/.test(sql.replace(/CREATE POLICY[^;]+;/g,'')));
 assert.ok(!/c\.title|case_title|external_number/.test(sql));
});
