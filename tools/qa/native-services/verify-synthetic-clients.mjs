import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {testTotp} from '../verify-native-restore.mjs';

// The official native runner is disposable. Never accept a remote service URL.
const AUTH = 'http://127.0.0.1:21681';
const REST = 'http://127.0.0.1:21682';
const STORAGE = 'http://127.0.0.1:21683';
const service = process.env.SERVICE_KEY;
assert.ok(process.env.QA_FIXTURE && process.env.POSTGRES_HOST === '127.0.0.1'
  && process.env.POSTGRES_PORT === '21680' && process.env.TENANT_ID === 'qa-local'
  && service && process.env.STORAGE_BACKEND === 'file', 'Ejecuta mediante el ensayo nativo aislado.');
const {role, iss} = JSON.parse(Buffer.from(service.split('.')[1], 'base64url'));
assert.ok(role === 'service_role' && iss === 'qa-local', 'La credencial debe ser exclusiva del ensayo local.');

let stage = 'preparación';
const sessions = new Set();
async function call(origin, route, token, body, binary = false) {
  const response = await fetch(origin + route, {
    method: body === undefined ? (route.startsWith('/logout') ? 'POST' : 'GET') : 'POST',
    headers: {
      ...(token ? {Authorization: 'Bearer ' + token} : {}),
      ...(body === undefined ? {} : {'Content-Type': binary ? 'text/plain' : 'application/json'}),
    },
    body: body === undefined || binary ? body : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const row = await response.json().catch(() => ({}));
    const code = String(row.code ?? row.error_code ?? '');
    throw new Error('HTTP ' + response.status + (/^[a-zA-Z0-9_]+$/.test(code) ? ' ' + code : ''));
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') return null;
  if (binary && body === undefined) return Buffer.from(await response.arrayBuffer());
  return response.json();
}
const auth = (route, token, body) => call(AUTH, route, token, body);
const rpc = (name, token, body) => call(REST, '/rpc/' + name, token, body);
const chat = (action, token, data = {}) => rpc('lt22_chat', token, {p_action: action, p_data: data});
const logout = async (token) => {
  await auth('/logout?scope=local', token);
  sessions.delete(token);
};
async function createAccount(label) {
  const email = 'qa-chat-' + label + '-' + randomUUID().slice(0, 8) + '@example.invalid';
  const password = randomBytes(24).toString('hex');
  const user = await auth('/admin/users', service, {email, password, email_confirm: true});
  assert.match(user.id, /^[a-f\d-]{36}$/);
  return {id: user.id, email, password};
}
async function login(q) {
  const {access_token: token} = await auth('/token?grant_type=password', undefined,
    {email: q.email, password: q.password});
  assert.ok(token, 'No se obtuvo sesión local.');
  sessions.add(token);
  return token;
}
async function enter(q) {
  const outer = await login(q);
  const {event_id: opened} = await rpc('lt21_open_portal', outer, {});
  assert.match(opened, /^[a-f\d-]{36}$/);
  await logout(outer);
  const inner = await login(q);
  const factor = await auth('/factors', inner, {factor_type: 'totp', friendly_name: 'Autenticador ficticio'});
  const challenge = await auth('/factors/' + factor.id + '/challenge', inner, {});
  const result = await auth('/factors/' + factor.id + '/verify', inner,
    {challenge_id: challenge.id, code: testTotp(factor.totp.secret)});
  sessions.add(result.access_token);
  sessions.delete(inner);
  const {aal} = JSON.parse(Buffer.from(result.access_token.split('.')[1], 'base64url'));
  assert.equal(aal, 'aal2');
  const access = await rpc('lt21_enter_workspace', result.access_token, {p_portal_event: opened});
  assert.equal(access.user_id, q.id);
  return result.access_token;
}
function seed(owner, firm, pairs) {
  execFileSync('psql', ['-h', '127.0.0.1', '-p', '21680', '-U', 'supabase_admin',
    '-d', 'postgres', '--no-psqlrc', '-v', 'ON_ERROR_STOP=1'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    input: `BEGIN; INSERT INTO public.lt6_firms(id,name) VALUES ('${firm}','Firma chat ficticia');
      INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role)
      VALUES ('${owner.id}','${firm}','Abogado gestor ficticio','abogado');
      INSERT INTO lt_private.lt17_access_grants(user_id,firm_id,access_role)
      VALUES ('${owner.id}','${firm}','administrador');
      ${pairs.map(({record, caseId}, i) => `INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by)
       VALUES('${record}','${firm}','Cliente ficticio ${i + 1}','${owner.id}');
       INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id)
       VALUES('${caseId}','${firm}','${record}','Expediente ficticio de chat ${i + 1}','otro','${owner.id}');`).join('\n')}
      COMMIT;`,
  });
}
const changeMember = (ownerToken, thread, q, active) => chat('member', ownerToken, {
  thread_id: thread.id, user_id: q.id, active, revision: thread.revision, confirm_history: active,
  note: active ? 'Compartido para el ensayo local' : 'Acceso retirado al finalizar el ensayo local',
});
const send = (token, thread, body, fileId = null, share = false) => chat('send', token, {
  thread_id: thread.id, request_id: randomUUID(), body, file_id: fileId, confirm_share: share,
});
const unavailable = /HTTP 403 42501/;
try {
  stage = 'identidades y expedientes';
  const owner = await createAccount('gestor');
  const people = await Promise.all(['a', 'b'].map(createAccount));
  const pairs = people.map(account => ({account, record: randomUUID(), caseId: randomUUID()}));
  const firm = randomUUID();
  seed(owner, firm, pairs);
  stage = 'vincular cuentas y crear conversaciones';
  const manager = await enter(owner);
  for (const [i, q] of pairs.entries()) {
    const linked = await chat('link_account', manager, {
      client_id: q.record, email: q.account.email, display_name: 'Cliente ficticio ' + (i + 1),
      active: true, note: 'Vinculación de prueba sin correos reales',
    });
    assert.equal(linked.length, 1);
    assert.equal(linked[0]?.user_id, q.account.id);
    q.thread = await chat('create', manager, {
      case_id: q.caseId, kind: 'cliente', classification: 'compartido',
      title: 'Conversación ficticia ' + (i + 1), request_id: randomUUID(),
    });
    q.token = await enter(q.account);
    const profile = await chat('profile', q.token);
    assert.equal(profile.user_id, q.account.id);
    assert.equal(profile.role, 'cliente');
    assert.deepEqual(await chat('cases', q.token), []);
    assert.deepEqual(await chat('list', q.token), []);
    q.thread = await changeMember(manager, q.thread, q.account, true);
  }
  const internal = await chat('create', manager, {
    case_id: pairs[0].caseId, kind: 'interno', classification: 'secreto_profesional',
    title: 'Conversación interna ficticia', request_id: randomUUID(),
  });
  await send(manager, internal, 'Nota ficticia interna no compartida.');
  stage = 'audiencia y conversación de cada cliente';
  for (const [i, q] of pairs.entries()) {
    const own = await chat('list', q.token);
    const visible = await chat('cases', q.token);
    assert.deepEqual(own.map(t => t.id), [q.thread.id]);
    assert.deepEqual(visible.map(c => c.id), [q.caseId]);
    const detail = await chat('get', q.token, {thread_id: q.thread.id});
    assert.equal(detail.can_send, true);
    assert.equal(detail.can_manage, false);
    for (const thread of [internal, pairs[1 - i].thread]) {
      await assert.rejects(chat('get', q.token, {thread_id: thread.id}), unavailable);
    }
    assert.deepEqual(await call(REST, '/lt6_cases?select=id', q.token), []);
    const body = 'Mensaje de prueba compartido ' + (i + 1);
    await send(manager, q.thread, body, null, true);
    const reply = 'Respuesta local ficticia ' + (i + 1);
    await send(q.token, q.thread, reply);
    const messages = await chat('messages', manager, {thread_id: q.thread.id, after: 0});
    assert.deepEqual(messages.map(m => m.body), [body, reply]);
  }

  stage = 'integridad de archivo compartido y retiro de acceso';
  const [first, second] = pairs;
  const file = Buffer.from('777 Legaltech · adjunto exclusivamente ficticio.\n');
  const sha256 = createHash('sha256').update(file).digest('hex');
  const fileId = randomUUID();
  const prepared = await chat('prepare_file', manager, {
    thread_id: first.thread.id, file_id: fileId, filename: 'ensayo-cliente.txt',
    mime_type: 'text/plain', size_bytes: file.length, sha256,
  });
  await call(STORAGE, '/object/777-legaltech-chat/' + prepared.object_path, manager, file, true);
  await send(manager, first.thread, 'Adjunto de ensayo autorizado.', fileId, true);
  const downloaded = await chat('file', first.token, {thread_id: first.thread.id, file_id: fileId});
  const bytes = await call(STORAGE, '/object/authenticated/777-legaltech-chat/' + downloaded.object_path, first.token, undefined, true);
  assert.deepEqual(bytes, file);
  await assert.rejects(chat('file', second.token, {thread_id: first.thread.id, file_id: fileId}), unavailable);
  first.thread = await changeMember(manager, first.thread, first.account, false);
  assert.deepEqual(await chat('list', first.token), []);
  await assert.rejects(chat('get', first.token, {thread_id: first.thread.id}), unavailable);
  assert.deepEqual((await chat('list', second.token)).map(t => t.id), [second.thread.id]);
  console.log('Dos clientes ficticios: entrada local con TOTP, chats por expediente sin cruces, adjunto íntegro, retiro de acceso y continuidad del otro cliente verificados.');
} catch (error) {
  const safe = error instanceof Error && /^HTTP \d{3}( [a-zA-Z0-9_]+)?$/.test(error.message) ? ': ' + error.message : '';
  console.error('Falló el ensayo ficticio de clientes en ' + stage + safe + '.');
  process.exitCode = 1;
} finally {
  await Promise.allSettled([...sessions].map(logout));
}
