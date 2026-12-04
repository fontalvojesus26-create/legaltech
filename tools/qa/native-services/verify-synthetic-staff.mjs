import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {testTotp} from '../verify-native-restore.mjs';

// Deliberately no URL overrides. This companion runs only in the disposable
// official-services harness; it must never be connected to a hosted instance.
const auth = 'http://127.0.0.1:21681', rest = 'http://127.0.0.1:21682', store = 'http://127.0.0.1:21683';
if (process.env.POSTGRES_HOST !== '127.0.0.1' || process.env.POSTGRES_PORT !== '21680' ||
    !process.env.SERVICE_KEY || !process.env.QA_JWT) {
  throw new Error('El ensayo de personal requiere los servicios oficiales locales de QA.');
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const suffix = randomBytes(5).toString('hex');
const firmA = randomUUID(), firmB = randomUUID();
const a1 = randomUUID(), a2 = randomUUID(), b1 = randomUUID();
const clients = [randomUUID(), randomUUID(), randomUUID()];
const active = new Set();
const profiles = [
  {firm:firmA, cases:[a1], title:'Abogado titular A ficticio'},
  {firm:firmA, cases:[a1], title:'Abogado asignado A ficticio'},
  {firm:firmA, cases:[a2], title:'Abogado titular alterno A ficticio'},
  {firm:firmA, cases:[], title:'Abogado sin asignar A ficticio'},
  {firm:firmB, cases:[b1], title:'Abogado titular B ficticio'},
  {firm:firmA, cases:[a1,a2], title:'Administrador A ficticio', administrator:true},
];

async function request(base,path,{method='GET',body,token,expected=200}={}) {
  const binary=Buffer.isBuffer(body);
  const response=await fetch(base+path,{
    method,
    headers:{
      ...(body===undefined?{}:{'Content-Type':binary?'application/pdf':'application/json'}),
      ...(token?{Authorization:'Bearer '+token}:{}),
    },
    ...(body===undefined?{}:{body:binary?body:JSON.stringify(body)}),
    redirect:'error',
    signal:AbortSignal.timeout(15000),
  });
  assert.ok([expected].flat().includes(response.status),
    'HTTP '+response.status+' inesperado en '+path.split('?')[0].split('/').slice(0,3).join('/'));
  if (!response.ok || response.status===204 || response.headers.get('content-length')==='0') return null;
  if (response.headers.get('content-type')?.includes('application/pdf')) return Buffer.from(await response.arrayBuffer());
  return response.json();
}
async function logout(token) {
  await request(auth,'/logout?scope=local',{method:'POST',token,expected:204});
  active.delete(token);
}
const selectCases = token => request(rest,'/lt6_cases?select=id', {token});
const listDocumentCases = token => request(rest,'/lt6_documents?select=case_id,object_path',{token});
const accessProfile = token => request(rest,'/rpc/lt17_access_profile',{method:'POST',body:{},token});
const sorted = values => [...values].sort();

async function enter(account) {
  const signIn=async()=>{
    const {access_token:token}=await request(auth,'/token?grant_type=password',{
      method:'POST',body:{email:account.email,password:account.password},
    });
    active.add(token);
    return token;
  };
  const outer=await signIn();
  assert.deepEqual(await selectCases(outer),[],'La portada no concede acceso a expedientes');
  const opened=await request(rest,'/rpc/lt21_open_portal',{method:'POST',body:{},token:outer});
  assert.equal(opened.user_id,account.id);
  assert.ok(uuid.test(opened.event_id),'La portada debe registrar su acceso separado');
  await logout(outer);
  const inner=await signIn();
  const factor=await request(auth,'/factors',{method:'POST',body:{factor_type:'totp',friendly_name:'Personal ficticio QA'},token:inner,expected:[200,201]});
  const challenge=await request(auth,'/factors/'+factor.id+'/challenge',{method:'POST',body:{},token:inner});
  const stepped=await request(auth,'/factors/'+factor.id+'/verify',{
    method:'POST',body:{challenge_id:challenge.id,code:testTotp(factor.totp.secret)},token:inner,
  });
  const token=stepped.access_token;
  active.delete(inner); // The stepped-up access token belongs to the same session.
  active.add(token);
  const jwt=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  assert.equal(jwt.aal,'aal2');
  assert.equal(jwt.sub,account.id);
  assert.deepEqual(await selectCases(token),[],'Falta registrar la entrada a la mesa');
  const workspace=await request(rest,'/rpc/lt21_enter_workspace',{method:'POST',body:{p_portal_event:opened.event_id},token});
  assert.equal(workspace.user_id,account.id);
  assert.equal(workspace.firm_id,account.firm);
  return token;
}

const [ownerA,assignedA,alternateA,unassignedA,ownerB,administrator]=profiles;
try {
  for (const [i,account] of profiles.entries()) {
    account.email='qa-synth-staff-'+suffix+'-'+i+'@example.invalid';
    account.password=randomBytes(32).toString('hex');
    const user=await request(auth,'/admin/users',{
      method:'POST', body:{email:account.email,password:account.password,email_confirm:true},
      token:process.env.SERVICE_KEY,expected:[200,201],
    });
    assert.ok(uuid.test(user.id),'Identificador de prueba inesperado');
    account.id=user.id;
  }
  assert.equal(new Set(profiles.map(a=>a.id)).size,6);
  const cases=[[a1,ownerA,clients[0]],[a2,alternateA,clients[1]],[b1,ownerB,clients[2]]];
  const seed=spawnSync('psql',['-h','127.0.0.1','-p','21680','-U','supabase_admin','-d','postgres','--no-psqlrc','-v','ON_ERROR_STOP=1'],{
    encoding:'utf8',
    input:`BEGIN;
      INSERT INTO public.lt6_firms(id,name) VALUES ('${firmA}','Despacho A ficticio'),('${firmB}','Despacho B ficticio');
      INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role) VALUES
        ${profiles.map(a=>`('${a.id}','${a.firm}','${a.title}','abogado')`).join(', ')};
      INSERT INTO lt_private.lt17_access_grants(user_id,firm_id,access_role)
        VALUES ('${administrator.id}','${firmA}','administrador');
      INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by) VALUES
        ${cases.map(([,owner,client],i)=>`('${client}','${owner.firm}','Cliente ficticio personal ${i+1}','${owner.id}')`).join(', ')};
      INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id) VALUES
        ${cases.map(([id,owner,client],i)=>`('${id}','${owner.firm}','${client}','Expediente ficticio personal ${i+1}','otro','${owner.id}')`).join(', ')};
      INSERT INTO public.lt6_members(firm_id,case_id,user_id,assigned_by)
        VALUES ('${firmA}','${a1}','${assignedA.id}','${ownerA.id}');
      COMMIT;`,
  });
  assert.equal(seed.status,0,'No se prepararon las firmas y expedientes ficticios.');

  for (const account of profiles) {
    account.token=await enter(account);
    const seen=await selectCases(account.token);
    assert.deepEqual(sorted(seen.map(c=>c.id)),sorted(account.cases),account.title+': alcance de expedientes');
    const profile=await accessProfile(account.token);
    assert.equal(profile.is_admin,!!account.administrator,account.title+': permiso de administración');
  }
  const docs = new Map();
  for (const [caseId,owner] of cases) {
    const id=randomUUID(), objectPath=[owner.firm,caseId,id,'qa-personal.pdf'].join('/');
    const content=Buffer.from('%PDF-1.7\nDocumento sintético '+caseId+'\n%%EOF\n');
    docs.set(caseId,{content,objectPath});
    await request(rest,'/lt6_documents',{method:'POST',body:{
      id,firm_id:owner.firm,case_id:caseId,title:'Documento ficticio de expediente',
      classification:'administrativo',object_path:objectPath,mime_type:'application/pdf',
      size_bytes:content.length,sha256:createHash('sha256').update(content).digest('hex'),created_by:owner.id,
    },token:owner.token,expected:[201,204]});
    await request(store,'/object/777-legaltech-v06/'+objectPath,{method:'POST',body:content,token:owner.token,expected:[200,201]});
  }
  for (const account of profiles) {
    const documents=await listDocumentCases(account.token);
    assert.deepEqual(sorted(documents.map(d=>d.case_id)),sorted(account.cases),account.title+': documentos visibles');
    for (const received of documents) {
      const expected=docs.get(received.case_id);
      assert.equal(received.object_path,expected.objectPath);
      const file=await request(store,'/object/authenticated/777-legaltech-v06/'+received.object_path,{token:account.token});
      assert.deepEqual(file,expected.content,'El documento ficticio no coincide');
    }
  }
  const filters={
    p_from:new Date(Date.now()-3_600_000).toISOString(),
    p_until:new Date(Date.now()+60_000).toISOString(),
  };
  for (const account of [ownerA,assignedA,alternateA,unassignedA,ownerB]) {
    await request(rest,'/rpc/lt21_access_report',{method:'POST',body:filters,token:account.token,expected:403});
  }
  const report=await request(rest,'/rpc/lt21_access_report',{method:'POST',body:filters,token:administrator.token});
  for (const user of profiles.filter(a=>a.firm===firmA)) {
    const entries=report.filter(e=>e.user_id===user.id);
    assert.deepEqual(sorted(entries.map(e=>e.stage)),['portal_open','workspace_enter']);
    const outer=entries.find(e=>e.stage==='portal_open');
    assert.equal(entries.find(e=>e.stage==='workspace_enter').parent_id,outer.id);
  }
  assert.equal(report.some(row=>row.user_id===ownerB.id),false,'El administrador no debe auditar otra firma');
  console.log('Personal ficticio: cinco abogados y un administrador, dos firmas, dos capas y TOTP; visibilidad de expedientes, descarga autorizada íntegra y bitácora administrativa por firma verificadas.');
} finally {
  // Services, fixtures and credentials are ephemeral; the harness deletes its
  // working directory even when assertions fail. Close all our used sessions.
  await Promise.allSettled([...active].map(logout));
}
