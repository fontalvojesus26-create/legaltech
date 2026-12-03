import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {testTotp,verifyNativeRestore} from '../tools/qa/verify-native-restore.mjs';

const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const doc='00000000-0000-4000-8000-000000000001';
const user='00000000-0000-4000-8000-000000000002';
const event='00000000-0000-4000-8000-000000000003';
const factor='00000000-0000-4000-8000-000000000004';
const firm='00000000-0000-4000-8000-000000000005';
const caseId='00000000-0000-4000-8000-000000000006';
const path=`${firm}/${caseId}/${doc}/qa-restoration.pdf`;
const bytes=Buffer.from('%PDF-1.7\nPrueba.');
const sha256=createHash('sha256').update(bytes).digest('hex');
const account={apiKey:'sb_publishable_testing',email:'qa@example.invalid',password:'ficticia-solamente',totpSecret:secret};
const valid={source:{...account,origin:'http://127.0.0.1:21431'},restored:{...account,origin:'http://127.0.0.1:21432'},documentId:doc,sha256};

test('verificador local: el código TOTP de QA coincide con el vector conocido',()=>{
  assert.equal(testTotp(secret,59000),'287082');
});

test('verificador local: rechaza destino remoto, mismos puertos y datos que no son de QA antes de consultar',async()=>{
  for(const change of [
    {origin:'https://example.com'}, {origin:valid.source.origin}, {email:'abogado@example.com'},
    {apiKey:'sb_secret_indebida'}, {origin:'http://127.0.0.1:21432/path'},
  ]){
    let fetchCalls=0;
    await assert.rejects(verifyNativeRestore({...valid,restored:{...valid.restored,...change}},{
      fetchFn:async()=>{fetchCalls++;},
    }));
    assert.equal(fetchCalls,0);
  }
});

function simulateStorage({corruptRestore=false}={}){
  const log=[];
  const logins=new Map();
  const fetchFn=async(raw,config)=>{
    const url=new URL(raw);
    const auth=config.headers.Authorization;
    log.push(url.origin+' '+url.pathname);
    const id=url.port;
    assert.equal(config.redirect,'error');
    assert.equal(config.headers.apikey,'sb_publishable_testing');
    if(url.pathname==='/auth/v1/token'){
      const count=(logins.get(id)??0)+1;
      logins.set(id,count);
      return Response.json({access_token:id+'-login'+count,user:{id:user}});
    }
    if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
    if(url.pathname==='/rest/v1/rpc/lt21_open_portal'){
      assert.equal(auth,'Bearer '+id+'-login1');
      return Response.json({event_id:event,user_id:user});
    }
    if(url.pathname==='/auth/v1/user'){
      assert.equal(auth,'Bearer '+id+'-login2');
      return Response.json({factors:[{id:factor,factor_type:'totp',status:'verified'}]});
    }
    if(url.pathname.endsWith('/challenge'))return Response.json({id:'challenge'});
    if(url.pathname.endsWith('/verify')){
      assert.deepEqual(JSON.parse(config.body),{challenge_id:'challenge',code:'287082'});
      return Response.json({access_token:id+'-mfa'});
    }
    assert.equal(auth,'Bearer '+id+'-mfa');
    if(url.pathname==='/rest/v1/rpc/lt21_enter_workspace'){
      assert.deepEqual(JSON.parse(config.body),{p_portal_event:event});
      return Response.json({event_id:event,user_id:user});
    }
    if(url.pathname==='/rest/v1/lt6_documents'){
      return Response.json([{id:doc,firm_id:firm,case_id:caseId,object_path:path,sha256,size_bytes:bytes.length}]);
    }
    assert.equal(url.pathname,'/storage/v1/object/authenticated/777-legaltech-v06/'+path);
    return new Response(corruptRestore&&id==='21432'?Buffer.alloc(bytes.length):bytes);
  };
  return {log,fetchFn};
}

test('verificador local: compara dos copias a través de doble acceso y descarga autenticada',async()=>{
  const {fetchFn,log}=simulateStorage();
  assert.deepEqual(await verifyNativeRestore(valid,{fetchFn,now:()=>59000}),{sameBytes:true,size:bytes.length,sha256});
  for(const origin of [valid.source.origin,valid.restored.origin]){
    const entry=log.indexOf(origin+' /rest/v1/rpc/lt21_enter_workspace');
    const metadata=log.indexOf(origin+' /rest/v1/lt6_documents');
    assert.ok(entry>=0&&metadata>entry);
  }
  const corrupted=simulateStorage({corruptRestore:true});
  await assert.rejects(verifyNativeRestore(valid,{fetchFn:corrupted.fetchFn,now:()=>59000}));
});
