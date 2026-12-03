import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const localOrigin=/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/;
const syntheticEmail=/^[a-z0-9._+-]+@example\.invalid$/i;
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(secret){
  const text=String(secret??'').toUpperCase();
  if(!/^[A-Z2-7]{16,128}$/.test(text)) throw Error('Se requiere un secreto TOTP exclusivo para QA, en Base32.');
  const bytes=[];let bits=0,value=0;
  for(const character of text){
    value=(value<<5)|alphabet.indexOf(character);
    bits+=5;
    if(bits>=8){bits-=8;bytes.push((value>>bits)&255);}
  }
  return Buffer.from(bytes);
}

export function testTotp(secret,milliseconds=Date.now()){
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(milliseconds/30000)));
  const bytes=createHmac('sha1',decodeBase32(secret)).update(counter).digest();
  const offset=bytes.at(-1)&15;
  return String((bytes.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}

export function validateRestoreFixture(fixture){
  if(!fixture||!uuid.test(fixture.documentId)||!/^[a-f0-9]{64}$/.test(fixture.sha256??'')) {
    throw Error('Indique el documento ficticio y la huella SHA-256 de referencia.');
  }
  for(const stage of [fixture.source,fixture.restored]){
    if(!stage||!localOrigin.test(stage.origin)||Number(new URL(stage.origin).port)>65535){
      throw Error('Esta prueba solo admite dos instalaciones aisladas en 127.0.0.1.');
    }
    if(!syntheticEmail.test(stage.email)||typeof stage.password!=='string'||stage.password.length<12){
      throw Error('Use únicamente una cuenta ficticia en example.invalid.');
    }
    if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(stage.apiKey??'')){
      throw Error('Solo se admite la clave publicable del entorno local.');
    }
    decodeBase32(stage.totpSecret);
  }
  if(fixture.source.origin===fixture.restored.origin)throw Error('La restauración necesita un segundo entorno local distinto.');
  return fixture;
}

async function checkOne(stage,documentId,expected,fetchFn,now){
  let token;
  async function call(label,path,{method='GET',body,binary=false}={}){
    const r=await fetchFn(stage.origin+path,{
      method,headers:{apikey:stage.apiKey,...(token?{Authorization:'Bearer '+token}:{}),
        ...(body!==undefined?{'Content-Type':'application/json'}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
      redirect:'error',signal:AbortSignal.timeout(20000),
    });
    if(!r.ok)throw Error(`${label}: HTTP ${r.status}`);
    return binary?Buffer.from(await r.arrayBuffer()):r.status===204?null:r.json();
  }
  const login=()=>call('Inicio de sesión','/auth/v1/token?grant_type=password',{
    method:'POST',body:{email:stage.email,password:stage.password},
  });
  const logout=()=>call('Cierre de sesión','/auth/v1/logout?scope=local',{method:'POST'});
  const first=await login();
  token=first.access_token;
  assert.ok(token&&uuid.test(first.user?.id),'La cuenta ficticia debe tener una identidad válida.');
  let opening;
  try{
    opening=await call('Apertura de portal','/rest/v1/rpc/lt21_open_portal',{method:'POST',body:{}});
    assert.ok(uuid.test(opening.event_id)&&opening.user_id===first.user.id,'La apertura debe corresponder a la cuenta ficticia.');
  }finally{await logout();}
  token=undefined;
  const second=await login();
  token=second.access_token;
  assert.ok(token&&token!==first.access_token&&second.user?.id===first.user.id,'Se requiere una segunda sesión de la misma cuenta.');
  try{
    const user=await call('Perfil de autenticación','/auth/v1/user');
    const factor=user.factors?.find(f=>f.factor_type==='totp'&&f.status==='verified');
    assert.ok(uuid.test(factor?.id),'La cuenta QA debe tener enrolado su propio autenticador.');
    const factorPath='/auth/v1/factors/'+encodeURIComponent(factor.id);
    const challenge=await call('Solicitud de código TOTP',factorPath+'/challenge',{method:'POST',body:{}});
    const verified=await call('Validación de código TOTP',factorPath+'/verify',{method:'POST',body:{
      challenge_id:challenge.id,code:testTotp(stage.totpSecret,now()),
    }});
    token=verified.access_token;
    assert.ok(token,'El proveedor debe devolver una sesión después del MFA.');
    const entry=await call('Entrada a la mesa','/rest/v1/rpc/lt21_enter_workspace',{
      method:'POST',body:{p_portal_event:opening.event_id},
    });
    assert.ok(uuid.test(entry.event_id)&&entry.user_id===first.user.id,'El acceso interno debe quedar registrado.');
    const rows=await call('Metadatos de documento','/rest/v1/lt6_documents?select=id,firm_id,case_id,object_path,sha256,size_bytes&id=eq.'+documentId);
    assert.ok(Array.isArray(rows)&&rows.length===1,'Debe verse un único documento sintético.');
    const file=rows[0];
    assert.ok(file.id===documentId&&uuid.test(file.firm_id)&&uuid.test(file.case_id));
    const path=[file.firm_id,file.case_id,documentId,'qa-restoration.pdf'].join('/');
    assert.equal(file.object_path,path,'Se permite descargar solo el archivo ficticio de recuperación.');
    assert.equal(file.sha256,expected);
    assert.ok(Number.isInteger(file.size_bytes)&&file.size_bytes>0&&file.size_bytes<=5*1024*1024);
    const bytes=await call('Descarga ficticia','/storage/v1/object/authenticated/777-legaltech-v06/'+path,{binary:true});
    assert.equal(bytes.length,file.size_bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),expected);
    return bytes;
  }finally{
    await logout();
  }
}

export async function verifyNativeRestore(fixture,{fetchFn=fetch,now=Date.now}={}){
  validateRestoreFixture(fixture);
  const original=await checkOne(fixture.source,fixture.documentId,fixture.sha256,fetchFn,now);
  const restored=await checkOne(fixture.restored,fixture.documentId,fixture.sha256,fetchFn,now);
  assert.deepEqual(original,restored,'Los bytes restaurados deben ser idénticos al original.');
  return {sameBytes:true,size:original.length,sha256:fixture.sha256};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(!process.argv[2])throw Error('Indique un archivo de prueba que no esté en el repositorio.');
    const fixture=JSON.parse(await readFile(process.argv[2],'utf8'));
    console.log(JSON.stringify(await verifyNativeRestore(fixture)));
  }catch(error){
    // El CLI no presenta datos de autenticación ni cuerpos de respuestas.
    console.error('No se pudo confirmar el acceso y la restauración de QA ('+error.name+').');
    process.exitCode=1;
  }
}
