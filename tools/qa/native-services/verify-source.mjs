import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const {testTotp}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/verify-native-restore.mjs').href);
const admin=process.env.SERVICE_KEY;
const a='http://127.0.0.1:21681',rest='http://127.0.0.1:21682',store='http://127.0.0.1:21683';
const firm=randomUUID(), cid=randomUUID(), doc=randomUUID(), cl=randomUUID();
const file=Buffer.from('%PDF-1.7\n777 Legaltech documento QA exclusivamente ficticio\n');
const path=firm+'/'+cid+'/'+doc+'/qa-restoration.pdf';
const expected=createHash('sha256').update(file).digest('hex');
const email='qa-portal@example.invalid',password=randomBytes(24).toString('hex');
async function call(base,path,method='GET',body,token){
 const response=await fetch(base+path,{method,headers:{'Content-Type':Buffer.isBuffer(body)?'application/pdf':'application/json',
  ...(token?{Authorization:'Bearer '+token}:{}),...(Buffer.isBuffer(body)?{'x-upsert':'false'}:{})},
  ...(body===undefined?{}:{body:Buffer.isBuffer(body)?body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok){
  let code='';try{const m=await response.json();code=String(m.code??m.error_code??'');}catch{}
  throw Error(path.split('?')[0]+' HTTP '+response.status+(code?' '+code:''));
 }
 if(response.status===204||response.headers.get('content-length')==='0')return null;
 return response.headers.get('content-type')?.includes('application/pdf')?Buffer.from(await response.arrayBuffer()):response.json();
}
const login=()=>call(a,'/token?grant_type=password','POST',{email,password});
const logout=(token)=>call(a,'/logout?scope=local','POST',undefined,token);
try{
 const account=await call(a,'/admin/users','POST',{email,password,email_confirm:true},admin);
 assert.match(account.id,/^[a-f0-9-]{36}$/);
 execFileSync('psql',['-h','127.0.0.1','-p',process.env.POSTGRES_PORT,'-U','supabase_admin','-d','postgres','--no-psqlrc','-v','ON_ERROR_STOP=1','-c',`
 INSERT INTO public.lt6_firms(id,name) VALUES ('${firm}','Firma ficticia');
 INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role) VALUES ('${account.id}','${firm}','Abogado QA','abogado');
 INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by) VALUES ('${cl}','${firm}','Cliente ficticio','${account.id}');
 INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id) VALUES ('${cid}','${firm}','${cl}','Expediente ficticio','otro','${account.id}');
 INSERT INTO public.lt6_members(firm_id,case_id,user_id,assigned_by) VALUES ('${firm}','${cid}','${account.id}','${account.id}') ON CONFLICT DO NOTHING;
 `],{stdio:'pipe'});

 const outer=await login();
 const opened=await call(rest,'/rpc/lt21_open_portal','POST',{},outer.access_token);
 assert.equal(opened.user_id,account.id);assert.ok(opened.body_html.length>1000);
 await logout(outer.access_token);
 const inner=await login();
 const factor=await call(a,'/factors','POST',{factor_type:'totp',friendly_name:'Prueba ficticia'},inner.access_token);
 const c=await call(a,'/factors/'+factor.id+'/challenge','POST',{},inner.access_token);
 const verified=await call(a,'/factors/'+factor.id+'/verify','POST',{challenge_id:c.id,code:testTotp(factor.totp.secret)},inner.access_token);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[]);
 const enter=await call(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:opened.event_id},verified.access_token);
 assert.equal(enter.user_id,account.id);
 assert.deepEqual(await call(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[{id:cid}]);
 await call(rest,'/lt6_documents','POST',{id:doc,firm_id:firm,case_id:cid,title:'PDF de ensayo',classification:'reservado',
   object_path:path,mime_type:'application/pdf',size_bytes:file.length,sha256:expected,created_by:account.id},verified.access_token);
 await call(store,'/object/777-legaltech-v06/'+path,'POST',file,verified.access_token);
 const bytes=await call(store,'/object/authenticated/777-legaltech-v06/'+path,'GET',undefined,verified.access_token);
 assert.deepEqual(bytes,file);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),expected);
 await logout(verified.access_token);
 if(process.env.QA_FIXTURE)await writeFile(process.env.QA_FIXTURE,JSON.stringify({email,password,totpSecret:factor.totp.secret,doc,cid,path,expected,account:account.id}),{mode:0o600,flag:'wx'});
 console.log('Flujo real de servicios locales: dos accesos, TOTP, expediente visible tras registrar entrada, PDF privado enviado y descargado con SHA-256 íntegra.');
}catch(e){console.error('Flujo de servicios locales no completado:',String(e.message??e).split('\n')[0]);process.exitCode=1;}
