import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {testTotp}=await import(pathToFileURL(process.env.QA_REPO+'/tools/qa/verify-native-restore.mjs').href);
const f=JSON.parse(await readFile(process.env.QA_FIXTURE,'utf8'));
const auth='http://127.0.0.1:21781',rest='http://127.0.0.1:21782',storage='http://127.0.0.1:21783';
async function req(origin,path,method='GET',body,token){
 const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  ...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error(path.split('?')[0]+' HTTP '+r.status);
 if(r.status===204||r.headers.get('content-length')==='0')return null;
 return r.headers.get('content-type')?.includes('application/pdf')?Buffer.from(await r.arrayBuffer()):r.json();
}
const login=()=>req(auth,'/token?grant_type=password','POST',{email:f.email,password:f.password});
const logout=token=>req(auth,'/logout?scope=local','POST',undefined,token);
try{
 const first=await login();
 const opening=await req(rest,'/rpc/lt21_open_portal','POST',{},first.access_token);
 assert.equal(opening.user_id,f.account);
 await logout(first.access_token);
 const second=await login();
 const profile=await req(auth,'/user','GET',undefined,second.access_token);
 const factor=profile.factors.find(x=>x.factor_type==='totp'&&x.status==='verified');
 assert.ok(factor);
 const challenge=await req(auth,'/factors/'+factor.id+'/challenge','POST',{},second.access_token);
 const verified=await req(auth,'/factors/'+factor.id+'/verify','POST',{challenge_id:challenge.id,code:testTotp(f.totpSecret)},second.access_token);
 assert.deepEqual(await req(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[]);
 await req(rest,'/rpc/lt21_enter_workspace','POST',{p_portal_event:opening.event_id},verified.access_token);
 assert.deepEqual(await req(rest,'/lt6_cases?select=id','GET',undefined,verified.access_token),[{id:f.cid}]);
 const rows=await req(rest,'/lt6_documents?select=id,sha256,object_path&id=eq.'+f.doc,'GET',undefined,verified.access_token);
 assert.deepEqual(rows,[{id:f.doc,sha256:f.expected,object_path:f.path}]);
 const bytes=await req(storage,'/object/authenticated/777-legaltech-v06/'+f.path,'GET',undefined,verified.access_token);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),f.expected);
 await logout(verified.access_token);
 console.log('Restauración real local: MFA, permisos de las dos capas, metadatos y PDF conservados tras recuperar base y objetos en puertos distintos.');
}catch(e){console.error('Restauración de prueba: '+String(e.message??e).split('\n')[0]);process.exitCode=1}
