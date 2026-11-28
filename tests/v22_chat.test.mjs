import test from 'node:test';import assert from 'node:assert/strict';import fs from'node:fs';
import{inspectChatFile,chatMessagePage,mergeChatMessages,chatAudience}from'../src/case-chat.mjs';
import{createRemoteClient}from'../src/remote-client.mjs';import{canOpenWorkspaceView}from'../src/workspace-access.mjs';
const uid='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',tid='33333333-3333-4333-8333-333333333333',fid='44444444-4444-4444-8444-444444444444',req='55555555-5555-4555-8555-555555555555';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey='sb_publishable_fake_test';
const jwt=aal=>'head.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.signature';
const response=(v,status=200)=>({ok:status<300,status,json:async()=>v});
function mock({role='abogado',uploadFails=false,badDownload=false,badPath=false}={}){
 const calls=[];let fileMeta=null;const bytes=Buffer.from('Texto de prueba UTF-8');
 const fetch=async(u,o={})=>{calls.push({u,o});
  if(u.includes('/token?'))return response({access_token:jwt('aal1'),user:{id:uid}});
  if(u.endsWith('/user'))return response({id:uid,email:'qa@example.invalid',factors:[{id:'factor',factor_type:'totp',status:'verified'}]});
  if(u.endsWith('/challenge'))return response({id:'challenge'});if(u.endsWith('/verify'))return response({access_token:jwt('aal2')});
  if(u.includes('/lt6_staff?'))return response([{user_id:uid,firm_id:firm,role,active:true}]);
  if(u.endsWith('/rpc/lt22_chat')){const {p_action:a,p_data:d}=JSON.parse(o.body);
   if(a==='profile')return response({user_id:uid,firm_id:firm,role,active:true,display_name:'Persona ficticia'});
   if(a==='send')return response({seq:1,id:req,thread_id:d.thread_id,created_by:uid,request_id:d.request_id,body:d.body});
   if(a==='prepare_file'){fileMeta={...d,id:d.file_id,firm_id:firm,created_by:uid,object_path:`${firm}/${tid}/${uid}/${fid}/attachment.txt`};if(badPath)fileMeta.object_path='otra-ruta.txt';return response(fileMeta);}
   if(a==='file')return response(fileMeta);return response([]);
  }
  if(u.includes('/storage/v1/object/authenticated/')){const b=badDownload?Buffer.from('X'.repeat(bytes.length)):bytes;return{ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};}
  if(u.includes('/storage/v1/object/')){if(uploadFails)throw Error('Respuesta perdida de carga');return response({});}
  return response({},404);
 };return{fetch,calls,bytes};
}
async function login(m,extra={}){const c=createRemoteClient({url,publishableKey,...extra},m.fetch);await c.signIn('qa@example.invalid','contraseña ficticia');await c.verifyMfa('123456');return c;}
test('chat: perfil de cliente se valida en el servidor sin consultar al personal',async()=>{
 const m=mock({role:'cliente'}),c=await login(m,{chatPortalEnabled:true});assert.equal(c.authenticated,true);assert.equal(m.calls.some(v=>v.u.includes('/lt6_staff?')),false);assert.ok(m.calls.some(v=>v.o.body&&JSON.parse(v.o.body).p_action==='profile'));
 assert.equal(canOpenWorkspaceView({active:true,role:'cliente'},{},'chat'),true);for(const view of ['writing','cases','team','access','marketing'])assert.equal(canOpenWorkspaceView({active:true,role:'cliente'},{},view),false);
 assert.equal(canOpenWorkspaceView({active:true,role:'marketing'},{marketing:true},'chat'),false);
});
test('chat: MFA y parámetros inválidos impiden consultas y envíos',async()=>{
 const m=mock(),c=createRemoteClient({url,publishableKey},m.fetch);await assert.rejects(c.listChats(),/MFA/);await assert.rejects(c.listChatMessages({threadId:tid}),/MFA/);assert.equal(m.calls.length,0);
 await assert.rejects(c.sendChatMessage({threadId:tid,requestId:req,body:' '}),/Escribe/);await assert.rejects(c.listChatMessages({threadId:tid,before:5,after:2}),/Cursor/);await assert.rejects(c.changeChatMember({threadId:tid,userId:uid,active:true,revision:1,note:'Prueba de alta',confirmHistory:false}),/confirme/);
});
test('chat: el envío conserva nonce y confirmación sin elegir identidad o fecha',async()=>{
 const m=mock(),c=await login(m);await c.sendChatMessage({threadId:tid,body:' Mensaje de prueba ',requestId:req,confirmShare:true,created_by:firm});
 const payload=JSON.parse(m.calls.at(-1).o.body);assert.deepEqual(payload,{p_action:'send',p_data:{thread_id:tid,body:'Mensaje de prueba',file_id:null,request_id:req,confirm_share:true}});
});
test('chat: cursores conservan orden y reintentos no duplican filas visibles',()=>{
 const rows=Array.from({length:51},(_,i)=>({seq:100-i,body:'Mensaje '+i}));const page=chatMessagePage(rows);assert.equal(page.hasMore,true);assert.equal(page.messages[0].seq,51);assert.equal(page.messages.at(-1).seq,100);
 assert.equal(mergeChatMessages(page.messages,[page.messages[0],{seq:101,body:'Nuevo'}]).length,51);assert.throws(()=>chatMessagePage([{seq:Number.MAX_SAFE_INTEGER+1,body:'Dato inválido'}]));assert.match(chatAudience({kind:'cliente'}),/todo el historial/);
});
test('chat: adjuntos comprueban extensión, tamaño, firma y texto UTF-8',async()=>{
 const f=new File(['Texto de prueba UTF-8'],'soporte.txt',{type:'text/plain'});const meta=await inspectChatFile(f);assert.equal(meta.mime_type,'text/plain');assert.match(meta.sha256,/^[a-f0-9]{64}$/);
 await assert.rejects(inspectChatFile(new File(['contenido'],'falso.pdf',{type:'application/pdf'})),/contenido/);
 await assert.rejects(inspectChatFile(new File([new Uint8Array([255,0])],'binario.txt',{type:'text/plain'})),/UTF-8/);
 await assert.rejects(inspectChatFile(new File(['<script>'],'ejecutable.html',{type:'text/html'})),/Adjunta/);
 await assert.rejects(inspectChatFile({name:'grande.pdf',size:5242881,type:'application/pdf',arrayBuffer:async()=>new ArrayBuffer(0)}),/Adjunta/);
});
test('chat: una carga con respuesta perdida se recupera comprobando el archivo, sin sobrescribir',async()=>{
 const m=mock({uploadFails:true}),c=await login(m);const result=await c.uploadChatFile({threadId:tid,fileId:fid,file:new File([m.bytes],'soporte.txt',{type:'text/plain'})});assert.equal(result.id,fid);
 const upload=m.calls.find(v=>v.u.includes('/storage/v1/object/')&&!v.u.includes('/authenticated/'));assert.equal(upload.o.headers['x-upsert'],'false');assert.equal(upload.o.method,'POST');assert.equal(m.calls.filter(v=>v.u.includes('/storage/v1/object/')&&!v.u.includes('/authenticated/')).length,1);
});
test('chat: rutas discordantes y archivos alterados bloquean carga/descarga',async()=>{
 const m=mock({badDownload:true}),c=await login(m);await assert.rejects(c.uploadChatFile({threadId:tid,fileId:fid,file:new File([m.bytes],'soporte.txt',{type:'text/plain'})}),/SHA-256/);
 const m2=mock({badPath:true}),c2=await login(m2);await assert.rejects(c2.uploadChatFile({threadId:tid,fileId:fid,file:new File([m2.bytes],'soporte.txt',{type:'text/plain'})}),/no corresponde/);assert.equal(m2.calls.some(v=>v.u.includes('/storage/v1/object/')),false);
});
test('chat: controles presentes y texto renderizado sin interpretar HTML de los participantes',()=>{
 const ui=fs.readFileSync(new URL('../public/chat-ui.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/supabase.html',import.meta.url),'utf8');for(const id of new Set([...ui.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1])))assert.ok(html.includes('id="'+id+'"'),'Falta '+id);assert.doesNotMatch(ui,/innerHTML\s*=/);assert.match(ui,/textContent/);assert.match(ui,/15000/);
});
