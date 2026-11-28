import test from 'node:test';
import assert from 'node:assert/strict';
import {createRemoteClient}from '../src/remote-client.mjs';
import {canOpenWorkspaceView}from '../src/workspace-access.mjs';
const url='https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey='sb_publishable_test';
const uid='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const jwt=aal=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal,sub:uid})).toString('base64url')+'.sig';
const response=(data,status=200)=>({ok:status<400,status,json:async()=>data});
const sample={contactName:'Contacto ficticio',phone:'000',source:'Instagram',receivedOn:'2026-10-30',summary:'Caso ficticio privado',note:'Registro ficticio inicial'};
function mock(){const calls=[];let fail=false;return{calls,setConflict(){fail=true;},async fetch(uri,options={}){calls.push({uri,options});
 if(uri.includes('/token?'))return response({access_token:jwt('aal1'),expires_in:3600,user:{id:uid}});
 if(uri.includes('/auth/v1/user'))return response({id:uid,factors:[{id:'f',factor_type:'totp',status:'verified'}]});
 if(uri.includes('/factors/f/challenge'))return response({id:'c'});
 if(uri.includes('/factors/f/verify'))return response({access_token:jwt('aal2'),expires_in:3600});
 if(uri.includes('/lt6_staff?'))return response([{user_id:uid,firm_id:id,display_name:'Marketing ficticio',role:'marketing',active:true}]);
 if(uri.includes('/rpc/lt17_access_profile'))return response({is_admin:false,marketing:true});
 if(uri.includes('/rpc/lt18_list_marketing'))return response([]);
 if(uri.includes('/lt17_marketing_versions'))return fail?response({message:'El caso cambió; actualice antes de guardar'},409):response([{id,intake_id:id,revision:1}]);
 throw Error('Consulta inesperada '+uri);
 }};}
async function login(m){const c=createRemoteClient({url,publishableKey},m.fetch);await c.signIn('ficticio@example.invalid','contraseña');await c.verifyMfa('123456');return c;}
test('Marketing: menú y navegación solo permiten Marketing al encargado y ambas áreas al administrador',()=>{
 const marketer={role:'marketing',active:true},lawyer={role:'abogado',active:true},access={marketing:true,is_admin:false};
 assert.equal(canOpenWorkspaceView(marketer,access,'marketing'),true);
 for(const view of ['overview','cases','agenda','tasks','documents','import','team','library'])assert.equal(canOpenWorkspaceView(marketer,access,view),false);
 assert.equal(canOpenWorkspaceView(lawyer,{marketing:false},'marketing'),false);
 assert.equal(canOpenWorkspaceView(lawyer,{marketing:true,is_admin:true},'marketing'),true);
 assert.equal(canOpenWorkspaceView(lawyer,{marketing:true,is_admin:true},'cases'),true);
 assert.equal(canOpenWorkspaceView({...marketer,active:false},access,'marketing'),false);
});
test('Marketing: sin MFA no consulta perfil, listado o historial ni guarda casos',async()=>{
 const m=mock(),c=createRemoteClient({url,publishableKey},m.fetch);
 for(const work of [()=>c.getAccessProfile(),()=>c.listMarketing(),()=>c.listMarketingHistory(id),()=>c.saveMarketing(sample)])await assert.rejects(work(),/MFA/);
 assert.equal(m.calls.length,0);
});
test('Marketing: MFA acepta el rol específico sin cargar expedientes ni equipo',async()=>{
 const m=mock(),c=await login(m);assert.deepEqual(await c.getAccessProfile(),{is_admin:false,marketing:true});
 assert.equal(m.calls.some(c=>/lt6_cases|lt6_clients|lt6_documents/.test(c.uri)),false);
});
test('Marketing: guarda revisiones sin enviar privilegios, autoría, fecha o firma del navegador',async()=>{
 const m=mock(),c=await login(m);await c.saveMarketing({...sample,intakeId:id,previousId:uid,stage:'contactado',firmId:uid,createdBy:uid,isAdmin:true});
 const body=JSON.parse(m.calls.at(-1).options.body);assert.equal(body.previous_id,uid);assert.equal(body.intake_id,id);
 for(const field of ['firm_id','created_by','created_at','revision','is_admin','role'])assert.equal(field in body,false);
 m.setConflict();await assert.rejects(c.saveMarketing({...sample,intakeId:id,previousId:uid}),/actualice antes/);
});
test('Marketing: valida contacto, fechas, estado inicial y filtros antes de consultar',async()=>{
 const m=mock(),c=await login(m),count=m.calls.length;
 for(const data of [{phone:'',email:''},{email:'incorrecto'},{receivedOn:'2026-02-30'},{followUpOn:'2026-13-01'},{stage:'contratado'},{intakeId:id},{note:'x'}])await assert.rejects(c.saveMarketing({...sample,...data}),/Complete/);
 await assert.rejects(c.listMarketing({stage:'admin'}),/inválido/);await assert.rejects(c.listMarketing({page:-1}),/inválido/);await assert.rejects(c.listMarketing({followup:'invalido'}),/inválido/);assert.equal(m.calls.length,count);
 await c.listMarketing({stage:'nuevo',query:'campaña & canal',page:2});assert.deepEqual(JSON.parse(m.calls.at(-1).options.body),{p_stage:'nuevo',p_query:'campaña & canal',p_followup:'todos',p_page:2});
});

test('Marketing: seguimiento viaja al servidor antes de paginar',async()=>{const m=mock(),c=await login(m);await c.listMarketing({followup:'hoy',page:3});assert.equal(JSON.parse(m.calls.at(-1).options.body).p_followup,'hoy');});
