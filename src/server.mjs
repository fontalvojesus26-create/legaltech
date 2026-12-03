import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { db, one, all, run, transaction, DATA_DIR } from './db.mjs';
import { handleLegalRoutes, handleCaseLegalReferences } from './legal-library.mjs';
import { handleAnalysisRoutes } from './document-analysis.mjs';
import { handleSupabaseAndPrivacyRoutes, mirrorDocumentToSupabaseStorage, loadSupabaseConfig } from './supabase.mjs';
import { verifyRemoteConfig } from './remote-client.mjs';
import { ROLES, CLASSIFICATIONS, canCreateClient, canCreateCase, canAssign,
 canCreateTerm, canValidateTerm, canReadDocument, canUploadDocument } from './permissions.mjs';

// EXCLUSIVAMENTE PROTOTIPO LOCAL / CONECTOR HÍBRIDO SUPABASE; no exponer el puerto HTTP sin TLS/Auth.
const HOST='127.0.0.1', PORT=Number(process.env.PORT || 7777);
const BLOBS=path.join(DATA_DIR,'blobs');
fs.mkdirSync(BLOBS,{recursive:true,mode:0o700});
const PUBLIC=path.resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const LOGIN_ATTEMPTS=new Map();
const SESSION_MS=8*60*60*1000, MAX_JSON=8*1024*1024, MAX_FILE=5*1024*1024;
const EVENT_TYPES=['notificacion','audiencia','providencia','radicacion','prueba','otra'];
const NOTIFICATION_METHODS=['personal','electronica','estado','estrados','aviso','otra'];
class ApiError extends Error { constructor(status,message){super(message);this.status=status;} }
const fail=(status,msg)=>{ throw new ApiError(status,msg); };
function send(res,status,data,headers={}){
 const body=Buffer.from(JSON.stringify(data));
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':body.length,...headers});res.end(body);
}
function audit(actor,action,entityType,entityId,result,ip,details=null){
 run('INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,result,ip,details) VALUES(?,?,?,?,?,?,?,?)',randomUUID(),actor||null,action,entityType,entityId||null,result,ip||null,details);
}
function readJson(req){return new Promise((resolve,reject)=>{
 let bytes=0,chunks=[];
 req.on('data',c=>{bytes+=c.length;if(bytes>MAX_JSON){reject(new ApiError(413,'Cuerpo demasiado grande'));req.destroy();return;} chunks.push(c);});
 req.on('end',()=>{try{ const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!obj || Array.isArray(obj)||typeof obj!=='object')throw Error();resolve(obj); }catch{reject(new ApiError(400,'JSON inválido'));}});
 req.on('error',reject);
});}
function requiredStr(value,label,max=250){
 if(typeof value!=='string'||!value.trim()||value.length>max)fail(400,`Campo inválido: ${label}`);
 return value.trim();
}
function optionalStr(value,label,max=250){
 if(value===undefined||value===null||value==='')return null;
 return requiredStr(value,label,max);
}
function dateOnly(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))fail(400,'Fecha inválida: AAAA-MM-DD');
 const d=new Date(s+'T00:00:00.000Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==s)fail(400,'Fecha inexistente');
 return s;
}
function bogotaDate(){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const o=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${o.year}-${o.month}-${o.day}`;}
function cookieVal(req,name){const found=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));return found?.slice(name.length+1)||null;}
function currentUser(req){
 const token=cookieVal(req,'lt_session');if(!token)return null;
 const tokenHash=createHash('sha256').update(token).digest('hex');
 return one('SELECT u.id,u.name,u.email,u.role,u.supabase_uid,s.csrf_token FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1',tokenHash,Date.now())||null;
}
function enforceCsrf(req,user){if(req.headers['x-csrf-token']!==user.csrf_token)fail(403,'Token CSRF ausente o inválido');}
function originCheck(req){
 const origin=req.headers.origin;
 if(origin && origin!==`http://${req.headers.host}`)fail(403,'Origen no permitido');
}
function memberFor(caseId,user,ip){
 const membership=one('SELECT c.id,c.owner_id,m.reserved_access FROM cases c JOIN case_members m ON m.case_id=c.id WHERE c.id=? AND m.user_id=?',caseId,user.id);
 if(!membership){audit(user.id,'access','case',caseId,'denied',ip);fail(404,'Expediente no encontrado');}
 return membership;
}
function visibleClient(clientId,user){return one(`SELECT cl.id FROM clients cl WHERE cl.id=? AND
 (cl.created_by=? OR cl.intake_lawyer_id=? OR EXISTS(SELECT 1 FROM cases c JOIN case_members m ON m.case_id=c.id
 WHERE c.client_id=cl.id AND m.user_id=?))`,clientId,user.id,user.id,user.id);}
function safeFileName(name){
 const str=requiredStr(name,'nombre del archivo',180);
 if(str.includes('/')||str.includes('\\')||str==='.'||str==='..')fail(400,'Nombre de archivo no permitido');
 return str.replace(/[\r\n"\\]/g,'_');
}
function determineMime(name,buffer){
 const extension=path.extname(name).toLowerCase();
 if(extension==='.pdf' && buffer.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
 if(extension==='.docx' && buffer.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])))return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 if(extension==='.xlsx' && buffer.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])))return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 if(extension==='.pptx' && buffer.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])))return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
 if(extension==='.txt' && !buffer.includes(0))return 'text/plain';
 fail(400,'Archivo inválido: admite PDF, DOCX, XLSX, PPTX o TXT con firma básica');
}
function staticFile(res,pathname){
 const files={'/classification-ui.js':'classification-ui.js','/review-queue-ui.js':'review-queue-ui.js','/operations-ui.js':'operations-ui.js','/case-followup-ui.js':'case-followup-ui.js','/case-profile-ui.js':'case-profile-ui.js','/case-profile.mjs':'../src/case-profile.mjs','/quality-ui.js':'quality-ui.js','/team-access-ui.js':'team-access-ui.js','/activar-equipo.html':'activar-equipo.html','/staff-onboarding-ui.js':'staff-onboarding-ui.js','/staff-onboarding.mjs':'../src/staff-onboarding.mjs','/office-ui.js':'office-ui.js','/times-ui.js':'times-ui.js','/alerts-ui.js':'alerts-ui.js','/alert-center.mjs':'../src/alert-center.mjs','/term-ui.js':'term-ui.js','/term-calendar.mjs':'../src/term-calendar.mjs','/links-ui.js':'links-ui.js','/onboarding-ui.js':'onboarding-ui.js','/client-onboarding.mjs':'../src/client-onboarding.mjs','/acceso-cliente.html':'acceso-cliente.html','/accounts-ui.js':'accounts-ui.js','/premium.css':'premium.css','/shell-ui.js':'shell-ui.js','/ui-icons.mjs':'../src/ui-icons.mjs','/chat-ui.js':'chat-ui.js','/case-chat.mjs':'../src/case-chat.mjs','/portal-gate.js':'portal-gate.js','/portal-access.mjs':'../src/portal-access.mjs','/access-ui.js':'access-ui.js','/legal-reference.mjs':'../src/legal-reference.mjs','/writing-ui.js':'writing-ui.js','/writing-workshop.mjs':'../src/writing-workshop.mjs','/assistant-ui.js':'assistant-ui.js','/case-assistant.mjs':'../src/case-assistant.mjs','/marketing-ui.js':'marketing-ui.js','/marketing-contact.mjs':'../src/marketing-contact.mjs','/workspace-access.mjs':'../src/workspace-access.mjs','/document-ui.js':'document-ui.js','/document-ocr.js':'document-ocr.js','/agenda-ui.js':'agenda-ui.js','/agenda-calendar.mjs':'../src/agenda-calendar.mjs','/task-ui.js':'task-ui.js','/import-ui.js':'import-ui.js','/legal-ui.js':'legal-ui.js','/':'index.html','/app.js':'app.js','/style.css':'style.css', '/supabase.html':'portal-gate.html', '/supabase-app.js':'supabase-app.js', '/portal-target.mjs':'../src/portal-target.mjs','/remote-client.mjs':'../src/remote-client.mjs', '/deadline-board.mjs':'../src/deadline-board.mjs'};
 const file=files[pathname]||(pathname.startsWith('/vendor/')&&!pathname.includes('..')&&/^[a-zA-Z0-9/_.-]+$/.test(pathname)?pathname.slice(1):null);if(!file)return false;
 const content=fs.readFileSync(path.resolve(PUBLIC,file));
 const mime=file.endsWith('.wasm')?'application/wasm':file.endsWith('.traineddata')?'application/octet-stream':(file.endsWith('.js') || file.endsWith('.mjs'))?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
 res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Content-Length':content.length});res.end(content);return true;
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');
 const remoteCsp = req.url?.split('?')[0] === '/supabase.html' || req.url?.split('?')[0] === '/supabase-app.js';
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; connect-src 'self'"+(remoteCsp ? ' https://wwiyzwsgtwctuyxgjyjj.supabase.co' : '')+"; img-src 'self' blob:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 const ip=req.socket.remoteAddress;
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const remoteOnly=process.env.SUPABASE_PORTAL_ENABLED==='1';
  if(remoteOnly && !pathname.startsWith('/vendor/') && !new Set(['/alerts-ui.js','/alert-center.mjs','/term-ui.js','/term-calendar.mjs','/accounts-ui.js','/premium.css','/shell-ui.js','/ui-icons.mjs','/chat-ui.js','/case-chat.mjs','/portal-gate.js','/portal-access.mjs','/access-ui.js','/public-config.json','/writing-ui.js','/writing-workshop.mjs','/assistant-ui.js','/case-assistant.mjs','/marketing-contact.mjs','/marketing-ui.js','/workspace-access.mjs','/document-ui.js','/document-ocr.js','/agenda-ui.js','/agenda-calendar.mjs','/task-ui.js','/import-ui.js','/legal-reference.mjs','/legal-ui.js','/supabase.html','/supabase-app.js','/portal-target.mjs','/remote-client.mjs','/deadline-board.mjs','/style.css','/api/lt6-public-config','/api/health']).has(pathname)){
   return send(res,404,{error:'El laboratorio SQLite está deshabilitado en modo Supabase'});
  }
  if(req.method==='GET' && staticFile(res,pathname))return;
  if(req.method==='GET' && pathname==='/api/health'){
   const sb=loadSupabaseConfig();
   return send(res,200,{status:'demo-local',version:'0.8.0',supabaseMode:sb.mode,supabaseConfigured:sb.configured,productionReady:false});
  }
  if(req.method==='GET' && ['/api/lt6-public-config','/public-config.json'].includes(pathname)){
   if(process.env.SUPABASE_PORTAL_ENABLED!=='1')return send(res,503,{error:'Portal Supabase no habilitado'});
   try {
    const sb=loadSupabaseConfig();
    const c=verifyRemoteConfig({url:sb.url,publishableKey:sb.anonKey});
    return send(res,200,{url:c.url,publishableKey:c.publishableKey,projectRef:c.ref,productionReady:false,portalGateRequired:true,chatPortalEnabled:true});
   }catch(e){return send(res,503,{error:'Configuración de Supabase incompleta o proyecto incorrecto'});}
  }
  if(req.method!=='GET')originCheck(req);
  if(req.method==='POST' && pathname==='/api/login'){
   const body=await readJson(req),email=requiredStr(body.email,'correo',200).toLowerCase();
   const password=requiredStr(body.password,'contraseña',512);
   const now=Date.now(), old=LOGIN_ATTEMPTS.get(ip)||[];
   const recent=old.filter(t=>now-t<15*60*1000);if(recent.length>=8)fail(429,'Demasiados intentos');
   const account=one('SELECT * FROM users WHERE email=? AND active=1',email);
   const salt=account?.password_salt||'00000000000000000000000000000000';
   const actual=scryptSync(password,salt,64);
   const expected=Buffer.from(account?.password_hash||'00'.repeat(64),'hex');
   const valid=actual.length===expected.length && timingSafeEqual(actual,expected);
   if(!valid){LOGIN_ATTEMPTS.set(ip,[...recent,now]);audit(null,'login','session',null,'denied',ip);fail(401,'Credenciales incorrectas');}
   LOGIN_ATTEMPTS.delete(ip);
   const token=randomBytes(32).toString('base64url'),csrf=randomBytes(32).toString('base64url');
   run('INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES(?,?,?,?)',createHash('sha256').update(token).digest('hex'),account.id,csrf,now+SESSION_MS);
   audit(account.id,'login','session',null,'success',ip);
   res.setHeader('Set-Cookie',`lt_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS/1000}`);
   return send(res,200,{user:{id:account.id,name:account.name,email:account.email,role:account.role,supabase_uid:account.supabase_uid||null},csrf});
  }
  const user=currentUser(req);
  if(!user)fail(401,'Sesión requerida');
  if(req.method!=='GET')enforceCsrf(req,user);
  if(req.method==='GET' && pathname==='/api/me')return send(res,200,{user:{id:user.id,name:user.name,email:user.email,role:user.role,supabase_uid:user.supabase_uid||null},csrf:user.csrf_token});
  if(req.method==='POST' && pathname==='/api/logout'){
   const token=cookieVal(req,'lt_session');run('DELETE FROM sessions WHERE token_hash=?',createHash('sha256').update(token).digest('hex'));
   audit(user.id,'logout','session',null,'success',ip);
   res.setHeader('Set-Cookie','lt_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(res,200,{ok:true});
  }
  if(req.method==='GET' && pathname==='/api/users'){
   if(user.role!=='abogado')fail(403,'Solo abogados pueden gestionar asignaciones');
   return send(res,200,{items:all('SELECT id,name,email,role,supabase_uid FROM users WHERE active=1 ORDER BY role,name')});
  }
  if(await handleSupabaseAndPrivacyRoutes({req,res,pathname,user,ip,send,readJson,requiredStr,optionalStr,visibleClient,audit,fail}))return;
  if(await handleLegalRoutes({req,res,pathname,user,ip,send,readJson,requiredStr,optionalStr,dateOnly,audit,fail}))return;
  if(req.method==='GET' && pathname==='/api/dashboard'){
   const day=bogotaDate();
   const summary=one(`SELECT
    (SELECT COUNT(*) FROM cases c JOIN case_members m ON m.case_id=c.id WHERE m.user_id=?) AS cases,
    (SELECT COUNT(*) FROM deadlines d JOIN case_members m ON m.case_id=d.case_id WHERE m.user_id=? AND d.completed_at IS NULL AND d.validated_at IS NULL) AS unreviewed,
    (SELECT COUNT(*) FROM deadlines d JOIN case_members m ON m.case_id=d.case_id WHERE m.user_id=? AND d.completed_at IS NULL AND d.due_date<?) AS past_dates,
    (SELECT COUNT(*) FROM deadlines d JOIN case_members m ON m.case_id=d.case_id WHERE m.user_id=? AND d.completed_at IS NULL AND d.validated_at IS NOT NULL AND d.due_date>=? AND d.due_date<=date(?, '+7 days')) AS upcoming,
    (SELECT COUNT(*) FROM deadlines d JOIN case_members m ON m.case_id=d.case_id WHERE m.user_id=? AND d.completed_at IS NOT NULL) AS completed`,
    user.id,user.id,user.id,day,user.id,day,day,user.id);
   return send(res,200,{as_of:day,summary,disclaimer:'Fechas introducidas manualmente; no constituyen vencimientos jurídicamente calculados'});
  }
  if(req.method==='GET' && pathname==='/api/lawyers'){
    return send(res,200,{items:all("SELECT id,name FROM users WHERE role='abogado' AND active=1 ORDER BY name")});
  }
  if(req.method==='GET' && pathname==='/api/clients'){
   return send(res,200,{items:all(`SELECT DISTINCT cl.id,cl.name,cl.privacy_basis,cl.created_at,cl.intake_lawyer_id,cl.created_by,
    (SELECT COUNT(*) FROM privacy_records pr WHERE pr.client_id=cl.id) AS privacy_records_count
    FROM clients cl
    LEFT JOIN cases c ON c.client_id=cl.id LEFT JOIN case_members m ON m.case_id=c.id AND m.user_id=?
    WHERE cl.created_by=? OR cl.intake_lawyer_id=? OR m.user_id=? ORDER BY cl.created_at DESC`,user.id,user.id,user.id,user.id)});
  }
  if(req.method==='POST' && pathname==='/api/clients'){
   if(!canCreateClient(user.role))fail(403,'Rol sin permiso');
   const body=await readJson(req),name=requiredStr(body.name,'nombre',150),id=randomUUID();
   const lawyerId=optionalStr(body.intake_lawyer_id,'abogado receptor',70);
   if(lawyerId&&!one("SELECT id FROM users WHERE id=? AND active=1 AND role='abogado'",lawyerId))fail(400,'Abogado receptor no disponible');
   // Solo identificación mínima ficticia. El abogado receptor ve el cliente antes de abrir expediente.
   run('INSERT INTO clients(id,name,created_by,intake_lawyer_id) VALUES(?,?,?,?)',id,name,user.id,lawyerId);
   audit(user.id,'create','client',id,'success',ip);
   return send(res,201,{id,name,privacy_basis:'pendiente',intake_lawyer_id:lawyerId});
  }
  const intakeMatch=pathname.match(/^\/api\/clients\/([a-zA-Z0-9-]+)\/assign$/);
  if(req.method==='POST' && intakeMatch){
   const clientId=intakeMatch[1],client=one('SELECT id,created_by FROM clients WHERE id=?',clientId);
   if(!client||client.created_by!==user.id)fail(404,'Cliente no disponible para asignación');
   const body=await readJson(req),lawyerId=requiredStr(body.intake_lawyer_id,'abogado receptor',70);
   if(!one("SELECT id FROM users WHERE id=? AND active=1 AND role='abogado'",lawyerId))fail(400,'Abogado receptor no disponible');
   if(one('SELECT id FROM cases WHERE client_id=? LIMIT 1',clientId))fail(409,'Cliente con expediente: no modificar asignación de recepción');
   run('UPDATE clients SET intake_lawyer_id=? WHERE id=?',lawyerId,clientId);
   audit(user.id,'assign_intake','client',clientId,'success',ip);
   return send(res,200,{ok:true,intake_lawyer_id:lawyerId});
  }
  if(req.method==='GET' && pathname==='/api/cases'){
   return send(res,200,{items:all(`SELECT c.id,c.code,c.title,c.specialty,c.case_number,c.status,c.owner_id,
     cl.name AS client_name FROM cases c JOIN clients cl ON cl.id=c.client_id
     JOIN case_members m ON m.case_id=c.id WHERE m.user_id=? ORDER BY c.created_at DESC`,user.id)});
  }
  if(req.method==='POST' && pathname==='/api/cases'){
   if(!canCreateCase(user.role))fail(403,'Solo abogados pueden abrir expedientes');
   const body=await readJson(req),clientId=requiredStr(body.client_id,'cliente',70);
   if(!visibleClient(clientId,user))fail(404,'Cliente no disponible');
   const title=requiredStr(body.title,'asunto',200),specialty=requiredStr(body.specialty,'especialidad',80),
     caseNumber=optionalStr(body.case_number,'radicado',100),id=randomUUID(),code='EXP-'+randomBytes(4).toString('hex').toUpperCase();
   transaction(()=>{
    run('INSERT INTO cases(id,code,title,specialty,case_number,client_id,owner_id) VALUES(?,?,?,?,?,?,?)',id,code,title,specialty,caseNumber,clientId,user.id);
    run('INSERT INTO case_members(case_id,user_id,reserved_access,assigned_by) VALUES(?,?,1,?)',id,user.id,user.id);
    audit(user.id,'create','case',id,'success',ip);
   });
   return send(res,201,{id,code,title,specialty});
  }
  const caseMatch=pathname.match(/^\/api\/cases\/([a-zA-Z0-9-]+)(?:\/(.*))?$/);
  if(caseMatch){
   const caseId=caseMatch[1],sub=caseMatch[2]||'';
   const membership=memberFor(caseId,user,ip);
   if(await handleCaseLegalReferences({req,res,caseId,sub,user,ip,send,readJson,requiredStr,audit,fail}))return;
   if(await handleAnalysisRoutes({req,res,caseId,sub,user,ip,membership,send,readJson,requiredStr,optionalStr,audit,fail}))return;
   if(req.method==='GET' && !sub){
    return send(res,200,{item:one(`SELECT c.id,c.code,c.title,c.specialty,c.case_number,c.status,c.owner_id,cl.name AS client_name
      FROM cases c JOIN clients cl ON cl.id=c.client_id WHERE c.id=?`,caseId)});
   }
   if(req.method==='GET' && sub==='members'){
    return send(res,200,{items:all(`SELECT u.id,u.name,u.role,m.reserved_access,c.owner_id FROM case_members m
     JOIN users u ON u.id=m.user_id JOIN cases c ON c.id=m.case_id WHERE m.case_id=?`,caseId)});
   }
   if(req.method==='POST' && sub==='members'){
    if(!canAssign(user.role,membership.owner_id===user.id))fail(403,'Solo el abogado titular asigna equipo');
    const body=await readJson(req),target=requiredStr(body.user_id,'usuario',70),person=one('SELECT id,role FROM users WHERE id=? AND active=1',target);
    if(!person)fail(404,'Usuario no encontrado');
    const reserved=person.role==='auxiliar' && body.reserved_access===true ? 1 : person.role==='abogado'?1:0;
    run(`INSERT INTO case_members(case_id,user_id,reserved_access,assigned_by) VALUES(?,?,?,?)
         ON CONFLICT(case_id,user_id) DO UPDATE SET reserved_access=excluded.reserved_access,assigned_by=excluded.assigned_by`,caseId,target,reserved,user.id);
    audit(user.id,'assign','case_member',`${caseId}:${target}`,'success',ip);
    return send(res,200,{ok:true,reserved_access:reserved===1});
   }
   const removeMatch=sub.match(/^members\/([a-zA-Z0-9-]+)$/);
   if(req.method==='DELETE' && removeMatch){
    if(!canAssign(user.role,membership.owner_id===user.id))fail(403,'Solo el abogado titular puede revocar accesos');
    const target=removeMatch[1];
    if(target===membership.owner_id)fail(409,'No se puede retirar al titular del expediente');
    const result=run('DELETE FROM case_members WHERE case_id=? AND user_id=?',caseId,target);
    if(!result.changes)fail(404,'Asignación inexistente');
    audit(user.id,'revoke','case_member',`${caseId}:${target}`,'success',ip);
    return send(res,200,{ok:true,accessRevoked:true});
   }
   if(req.method==='GET' && sub==='events'){
    const items=all(`SELECT e.id,e.event_type,e.title,e.event_date,e.classification,e.notes,
      e.document_id,e.created_at,u.name AS author_name FROM case_events e
      JOIN users u ON u.id=e.created_by WHERE e.case_id=? ORDER BY e.event_date DESC,e.created_at DESC`,caseId)
      .filter(e=>canReadDocument(user.role,e.classification,!!membership.reserved_access));
    audit(user.id,'list','case_event',caseId,'success',ip);
    return send(res,200,{items});
   }
   if(req.method==='POST' && sub==='events'){
    const body=await readJson(req);
    const classification=requiredStr(body.classification,'visibilidad',50);
    if(!CLASSIFICATIONS.includes(classification))fail(400,'Clasificación inválida');
    if(!canUploadDocument(user.role,classification))fail(403,'Sin permiso para registrar esta actuación');
    const eventType=requiredStr(body.event_type,'tipo',40);
    if(!EVENT_TYPES.includes(eventType))fail(400,'Tipo de actuación inválido');
    const title=requiredStr(body.title,'título de actuación',200);
    const eventDate=dateOnly(body.event_date);
    const notes=optionalStr(body.notes,'descripción',1500)||'Sin observaciones';
    const documentId=optionalStr(body.document_id,'documento',70);
    if(documentId){
      const doc=one('SELECT id,classification FROM documents WHERE id=? AND case_id=?',documentId,caseId);
      if(!doc||!canReadDocument(user.role,doc.classification,!!membership.reserved_access))fail(404,'Documento de soporte no disponible');
      if(classification==='administrativo' && doc.classification!=='administrativo')fail(400,'El soporte es más reservado que la actuación');
      if(classification==='trabajo' && ['reservado','secreto_profesional'].includes(doc.classification))fail(400,'La actuación debe conservar la reserva del soporte');
      if(classification==='reservado' && doc.classification==='secreto_profesional')fail(400,'Clasificación insuficiente para el soporte');
    }
    const id=randomUUID();
    run(`INSERT INTO case_events(id,case_id,event_type,title,event_date,classification,notes,document_id,created_by)
       VALUES(?,?,?,?,?,?,?,?,?)`,id,caseId,eventType,title,eventDate,classification,notes,documentId,user.id);
    audit(user.id,'create','case_event',id,'success',ip);
    return send(res,201,{id,title,event_date:eventDate,classification});
   }
   if(req.method==='GET' && sub==='deadlines'){
    return send(res,200,{items:all(`SELECT d.id,d.title,d.due_date,d.source_note,d.trigger_date,d.notification_method,d.rule_reference,d.assigned_to,u.name AS assignee_name,d.validated_by,d.validation_note,d.validated_at,d.completed_at,d.completed_by,d.completion_note
     FROM deadlines d LEFT JOIN users u ON u.id=d.assigned_to WHERE d.case_id=? ORDER BY d.completed_at IS NOT NULL,d.due_date`,caseId)});
   }
   if(req.method==='POST' && sub==='deadlines'){
    if(!canCreateTerm(user.role))fail(403,'Rol sin permiso');
    const body=await readJson(req),id=randomUUID(),title=requiredStr(body.title,'actuación',200),
       dueDate=dateOnly(body.due_date),sourceNote=requiredStr(body.source_note,'fundamento o soporte de fecha',500);
    const triggerDate=body.trigger_date?dateOnly(body.trigger_date):null;
    const ruleReference=optionalStr(body.rule_reference,'referencia normativa',500);
    const method=optionalStr(body.notification_method,'medio de notificación',30);
    if(method && !NOTIFICATION_METHODS.includes(method))fail(400,'Medio de notificación inválido');
    const assignee=optionalStr(body.assigned_to,'responsable',70);
    if(assignee && !one('SELECT user_id FROM case_members WHERE case_id=? AND user_id=?',caseId,assignee))fail(400,'Responsable no asignado al expediente');
    run(`INSERT INTO deadlines(id,case_id,title,due_date,source_note,created_by,trigger_date,notification_method,rule_reference,assigned_to)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,id,caseId,title,dueDate,sourceNote,user.id,triggerDate,method,ruleReference,assignee);
    audit(user.id,'create_unvalidated','deadline',id,'success',ip);
    return send(res,201,{id,title,due_date:dueDate,validated:false});
   }
   const validateMatch=sub.match(/^deadlines\/([a-zA-Z0-9-]+)\/validate$/);
   if(req.method==='POST' && validateMatch){
    if(!canValidateTerm(user.role))fail(403,'La revisión exige abogado asignado');
    const id=validateMatch[1],body=await readJson(req),note=requiredStr(body.validation_note,'nota de validación',1000);
    if(note.length<15)fail(400,'Describa la regla y el cómputo revisado (mínimo 15 caracteres)');
    const result=run(`UPDATE deadlines SET validated_by=?,validation_note=?,validated_at=CURRENT_TIMESTAMP
     WHERE id=? AND case_id=?`,user.id,note,id,caseId);
    if(!result.changes)fail(404,'Término no encontrado');
    audit(user.id,'validate_manual','deadline',id,'success',ip);
    return send(res,200,{ok:true,manualLegalReview:true});
   }
   const completeMatch=sub.match(/^deadlines\/([a-zA-Z0-9-]+)\/complete$/);
   if(req.method==='POST' && completeMatch){
    if(user.role!=='abogado')fail(403,'Solo un abogado asignado puede cerrar un término');
    const id=completeMatch[1],body=await readJson(req),note=requiredStr(body.completion_note,'evidencia del cumplimiento',1000);
    if(note.length<15)fail(400,'Describa cómo y dónde consta el cumplimiento');
    const result=run(`UPDATE deadlines SET completed_at=CURRENT_TIMESTAMP,completed_by=?,completion_note=?
      WHERE id=? AND case_id=? AND validated_at IS NOT NULL AND completed_at IS NULL`,user.id,note,id,caseId);
    if(!result.changes)fail(409,'Término inexistente, no revisado o ya cerrado');
    audit(user.id,'complete','deadline',id,'success',ip);
    return send(res,200,{ok:true,completionRecorded:true});
   }
   const reviseMatch=sub.match(/^deadlines\/([a-zA-Z0-9-]+)\/revise$/);
   if(req.method==='POST' && reviseMatch){
    if(!canAssign(user.role,membership.owner_id===user.id))fail(403,'Solo el abogado titular puede rectificar fechas');
    const body=await readJson(req),dueDate=dateOnly(body.due_date),sourceNote=requiredStr(body.source_note,'justificación de rectificación',500);
    if(sourceNote.length<15)fail(400,'Describa el motivo de la rectificación');
    const old=one('SELECT due_date,validated_at,completed_at FROM deadlines WHERE id=? AND case_id=?',reviseMatch[1],caseId);
    if(!old)fail(404,'Término no encontrado');
    if(old.completed_at)fail(409,'No se puede rectificar una tarea ya cerrada');
    transaction(()=>{
      run(`UPDATE deadlines SET due_date=?,source_note=?,validated_by=NULL,validation_note=NULL,validated_at=NULL WHERE id=? AND case_id=?`,dueDate,sourceNote,reviseMatch[1],caseId);
      audit(user.id,'revise_due_date','deadline',reviseMatch[1],'success',ip,`Fecha anterior: ${old.due_date}; fecha corregida: ${dueDate}`);
    });
    return send(res,200,{ok:true,revalidationRequired:true});
   }
   if(req.method==='GET' && sub==='audit'){
    if(!canAssign(user.role,membership.owner_id===user.id))fail(403,'Bitácora reservada al abogado titular');
    const items=all(`SELECT a.action,a.entity_type,a.entity_id,a.result,a.details,a.created_at,u.name AS actor_name FROM audit_events a
      LEFT JOIN users u ON u.id=a.actor_id WHERE
      (a.entity_type='case' AND a.entity_id=?) OR
      (a.entity_type='case_member' AND substr(a.entity_id,1,?)=?) OR
      (a.entity_type='deadline' AND a.entity_id IN (SELECT id FROM deadlines WHERE case_id=?)) OR
      (a.entity_type='case_event' AND (a.entity_id=? OR a.entity_id IN (SELECT id FROM case_events WHERE case_id=?))) OR
      (a.entity_type='document' AND (a.entity_id=? OR a.entity_id IN (SELECT id FROM documents WHERE case_id=?))) OR
      (a.entity_type='analysis' AND a.entity_id=?) OR
      (a.entity_type='analysis_fact' AND a.entity_id IN (SELECT id FROM analysis_facts WHERE case_id=?)) OR
      (a.entity_type='analysis_draft' AND a.entity_id IN (SELECT id FROM analysis_drafts WHERE case_id=?)) OR
      (a.entity_type='privacy_record' AND a.entity_id IN (SELECT pr.id FROM privacy_records pr JOIN cases c ON c.client_id=pr.client_id WHERE c.id=?))
      ORDER BY a.created_at DESC LIMIT 200`,caseId,caseId.length+1,caseId+':',caseId,caseId,caseId,caseId,caseId,caseId,caseId,caseId,caseId);
    return send(res,200,{items});
   }
   if(req.method==='GET' && sub==='documents'){
    const items=all('SELECT id,title,classification,original_name,sha256,size_bytes,storage_provider,supabase_object_path,created_at FROM documents WHERE case_id=? ORDER BY created_at DESC',caseId)
       .filter(d=>canReadDocument(user.role,d.classification,!!membership.reserved_access));
    audit(user.id,'list','document',caseId,'success',ip);
    return send(res,200,{items});
   }
   if(req.method==='POST' && sub==='documents'){
    const body=await readJson(req),classification=requiredStr(body.classification,'clasificación',60);
    if(!CLASSIFICATIONS.includes(classification))fail(400,'Clasificación incorrecta');
    if(!canUploadDocument(user.role,classification))fail(403,'Clasificación fuera de su permiso');
    const title=requiredStr(body.title,'título',200),filename=safeFileName(body.filename);
    if(typeof body.base64!=='string'||!body.base64||body.base64.length>MAX_FILE*1.38)fail(413,'Archivo demasiado grande');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64))fail(400,'Codificación no válida');
    const data=Buffer.from(body.base64,'base64');
    if(data.length===0||data.length>MAX_FILE)fail(413,'Tamaño no permitido (máximo 5 MB)');
    const mime=determineMime(filename,data),key=randomUUID(),filePath=path.join(BLOBS,key),id=randomUUID();
    const sha256=createHash('sha256').update(data).digest('hex');
    fs.writeFileSync(filePath,data,{flag:'wx',mode:0o600});
    let storageProvider='local',supabaseObjectPath=null;
    try{
     const mirror=await mirrorDocumentToSupabaseStorage({caseId,docId:id,filename,buffer:data,mime});
     if(mirror.mirrored){storageProvider=mirror.provider;supabaseObjectPath=mirror.objectPath;}
     transaction(()=>{
      run(`INSERT INTO documents(id,case_id,title,classification,original_name,mime_type,sha256,size_bytes,storage_key,storage_provider,supabase_object_path,uploaded_by)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,id,caseId,title,classification,filename,mime,sha256,data.length,key,storageProvider,supabaseObjectPath,user.id);
      audit(user.id,'upload','document',id,'success',ip,storageProvider==='supabase_storage'?`Supabase Storage: ${supabaseObjectPath}`:null);
     });
    }catch(err){fs.rmSync(filePath,{force:true});throw err;}
    return send(res,201,{id,title,classification,sha256,size_bytes:data.length,storage_provider:storageProvider,supabase_object_path:supabaseObjectPath});
   }
   const docMatch=sub.match(/^documents\/([a-zA-Z0-9-]+)\/download$/);
   if(req.method==='GET' && docMatch){
    const doc=one('SELECT * FROM documents WHERE id=? AND case_id=?',docMatch[1],caseId);
    if(!doc)fail(404,'Documento no encontrado');
    if(!canReadDocument(user.role,doc.classification,!!membership.reserved_access)){
       audit(user.id,'download','document',doc.id,'denied',ip);fail(403,'Documento reservado');
    }
    const bytes=fs.readFileSync(path.join(BLOBS,doc.storage_key));
    if(createHash('sha256').update(bytes).digest('hex')!==doc.sha256)fail(500,'Integridad documental comprometida');
    audit(user.id,'download','document',doc.id,'success',ip);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${doc.original_name}"`,'Content-Length':bytes.length});res.end(bytes);return;
   }
  }
  fail(404,'Ruta no encontrada');
 }catch(err){
  if(!res.headersSent){
   const status=err instanceof ApiError?err.status:500;
   if(status===500)console.error('Error interno:',err);
   send(res,status,{error:status===500?'Error interno del servicio':err.message});
  }
 }
});
db.exec('PRAGMA foreign_keys = ON');
if(!one("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")){
 console.error('Ejecute npm run migrate antes de iniciar.');process.exit(1);
}
server.listen(PORT,HOST,()=>console.log(`777 LEGALTECH demo activa en http://${HOST}:${server.address().port}`));
