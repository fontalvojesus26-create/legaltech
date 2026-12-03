import {normalizeCaseProfile}from './case-profile.mjs';
import {normalizeLegalSource,authorityNames} from './legal-reference.mjs';
import {isIsoDay} from './agenda-calendar.mjs';
import {requirePortalAccess}from './portal-access.mjs';
import {inspectChatFile}from './case-chat.mjs';
import {normalizeTermInput}from './term-calendar.mjs';
import {ALERT_KINDS,ALERT_VIEWS,alertReference,alertDestination}from './alert-center.mjs';
import {portalProjectRef} from './portal-target.mjs';
const legalSelect='id,firm_id,kind,authority,title,identifier,docket,decision_date,topics,summary,official_url,locator,excerpt,revision,status,review_note,reviewed_by,reviewed_at,created_at,updated_at';
// 777 LEGALTECH v0.7. Sin service_role en navegador. Exige segundo factor antes de consultas de negocio.
const projectPattern = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const roles=['abogado','auxiliar','secretaria','marketing','cliente'];
const validDate = v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v));
export function verifyRemoteConfig(config,expectedRef=portalProjectRef){
 if(!config||typeof config!=='object')throw Error('Falta configuración remota');
 const url=String(config.url||'').replace(/\/$/,'');
 const match=projectPattern.exec(url);
 if(!match||match[1]!==expectedRef||(config.projectRef&&config.projectRef!==expectedRef))throw Error('Supabase no coincide con el proyecto autorizado');
 if(!String(config.publishableKey||'').startsWith('sb_publishable_'))throw Error('Se requiere clave publicable');
 return {url,publishableKey:config.publishableKey,ref:expectedRef};
}
function encode(v){return encodeURIComponent(String(v));}
function jsonHeaders(key,token,extra={}){return {'apikey':key,...(token?{Authorization:`Bearer ${token}`}:{}),'Content-Type':'application/json',...extra};}
async function parseResponse(res){
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Error((typeof data.message==='string'&&data.message)||data.msg||data.error_description||data.error||`HTTP ${res.status}`);
 return data;
}
// Solo una comprobación de UX: los privilegios reales los determina PostgreSQL con un JWT verificado.
function tokenAal(token){
 try{return JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).aal||'aal1';}
 catch{return 'invalid';}
}
function requireSession(session){
 if(!session?.access_token||session.access_token.split('.').length!==3||tokenAal(session.access_token)!=='aal2')throw Error('Se requiere sesión verificada con MFA');
 if(!uuidPattern.test(session?.user?.id))throw Error('Identidad no verificada');
 return session.access_token;
}
export function createRemoteClient(rawConfig,fetchFn=fetch){
 const config=verifyRemoteConfig(rawConfig);
 const portalRequired=rawConfig.portalGateRequired===true;
 let session=null,preMfa=null,pendingFactor=null;
 async function auth(path,options={},token=null){
  const r=await fetchFn(config.url+'/auth/v1'+path,{method:options.method||'GET',headers:jsonHeaders(config.publishableKey,token),body:options.body?JSON.stringify(options.body):undefined});
  return parseResponse(r);
 }
 async function verifiedUser(token,expectedId){
  const v=await auth('/user',{},token);
  if(v.id!==expectedId||!uuidPattern.test(v.id))throw Error('La identidad autenticada no coincide');
  return {id:v.id,email:v.email};
 }
 async function refreshIfNeeded(){
  if(!session)throw Error('Se requiere sesión verificada con MFA');
  if(Date.now()+60000 < session.expires_at)return;
  if(!session.refresh_token){session=null;throw Error('Sesión expirada; ingrese nuevamente');}
  try{
   const r=await auth('/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});
   if(tokenAal(r.access_token)!=='aal2')throw Error('La sesión perdió la verificación MFA');
   await verifiedUser(r.access_token,session.user.id);
   session={...session,access_token:r.access_token,refresh_token:r.refresh_token||session.refresh_token,expires_at:Date.now()+(Number(r.expires_in)||300)*1000};
  }catch(e){session=null;throw e;}
 }
 async function api(path,options={}){
  await refreshIfNeeded();
  const token=requireSession(session);
  const r=await fetchFn(config.url+path,{method:options.method||'GET',headers:jsonHeaders(config.publishableKey,token,options.headers||{}),body:options.body?JSON.stringify(options.body):undefined});
  return parseResponse(r);
 }
 async function finishMfa(verified){
  if(!preMfa||!verified?.access_token||tokenAal(verified.access_token)!=='aal2')throw Error('No se pudo confirmar MFA');
  const user=await verifiedUser(verified.access_token,preMfa.user.id);
  session={access_token:verified.access_token,refresh_token:verified.refresh_token||preMfa.refresh_token||null,expires_at:Date.now()+(Number(verified.expires_in)||300)*1000,user};
  preMfa=null;pendingFactor=null;
  try{
   if(portalRequired){
    const p=requirePortalAccess(user.id);
    const entry=await api('/rest/v1/rpc/lt21_enter_workspace',{method:'POST',body:{p_portal_event:p.event_id}});
    if(entry?.user_id!==user.id||!uuidPattern.test(entry.event_id))throw Error('No se pudo registrar el acceso interno');
   }
   const list=rawConfig.chatPortalEnabled===true?[await api('/rest/v1/rpc/lt22_chat',{method:'POST',body:{p_action:'profile',p_data:{}}})]:await api(`/rest/v1/lt6_staff?select=user_id,firm_id,display_name,role,active&user_id=eq.${encode(user.id)}`);
   const staff=list[0];
   if(!staff?.active||!roles.includes(staff.role)||staff.user_id!==user.id)throw Error('Usuario sin autorización en 777 LEGALTECH');
   return staff;
  }catch(e){session=null;throw e;}
 }
 async function chat(action,data={}){return api('/rest/v1/rpc/lt22_chat',{method:'POST',body:{p_action:action,p_data:data}});}
 function chatUuid(id){if(!uuidPattern.test(id))throw Error('Identificador de chat inválido');return id;}
 return {
  async alertCenter(action,data={}){
   if(!['preferences','save_preferences','summary','list','read','unread','snooze','resume','open'].includes(action)||!data||typeof data!=='object')throw Error('Operación de avisos inválida');
   let body={};
   if(action==='save_preferences'){
    if(![3,7,14,30].includes(data.lead_days)||typeof data.mine!=='boolean'||!Number.isInteger(data.revision)||data.revision<0)throw Error('Selecciona anticipación y alcance');body={lead_days:data.lead_days,mine:data.mine,revision:data.revision};
   }else if(action==='list'){
    if(!ALERT_VIEWS.includes(data.view||'active')||data.kind&&!ALERT_KINDS.includes(data.kind)||data.page!==undefined&&(!Number.isInteger(data.page)||data.page<0||data.page>10000))throw Error('Filtros de avisos inválidos');
    if(data.case_id)chatUuid(data.case_id);body={view:data.view||'active',kind:data.kind||null,case_id:data.case_id||null,page:data.page||0};
   }else if(['read','unread','snooze','resume','open'].includes(action)){
    body=alertReference(data);if(action==='snooze'){if(![60,240,1440].includes(data.minutes))throw Error('Selecciona 1, 4 o 24 horas');body.minutes=data.minutes;}
   }
   const r=await api('/rest/v1/rpc/lt28_alerts',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='list'){if(!Array.isArray(r)||r.length>21)throw Error('Listado de avisos no disponible');for(const item of r)alertDestination(item);}
   else if(action==='summary'){if(!['total','unread','critical','snoozed','attention'].every(k=>Number.isSafeInteger(r?.[k])&&r[k]>=0)||!isIsoDay(r.today)||!Number.isFinite(Date.parse(r.refreshed_at)))throw Error('Resumen de avisos no disponible');}
   else if(['preferences','save_preferences'].includes(action)){if(![3,7,14,30].includes(r?.lead_days)||typeof r.mine!=='boolean'||!Number.isInteger(r.revision)||r.revision<0)throw Error('Preferencias no disponibles');}
   else alertDestination(r);return r;
  },
  async documentClassification(action,data={}){
   if(!['get','save'].includes(action)||!data||typeof data!=='object'||Array.isArray(data))throw Error('Operación de clasificación inválida');
   chatUuid(data.document_id);let body={document_id:data.document_id};
   if(action==='save'){
    chatUuid(data.request_id);if(data.previous_id!==null)chatUuid(data.previous_id);
    if(!/^[a-f0-9]{32}$/.test(data.fingerprint)||!['sentencia','auto','notificacion','candidato'].includes(data.document_kind)||!['radicado_coincide','pendiente_cotejo'].includes(data.match_status)
     ||typeof data.locator!=='string'||data.locator.trim().length<2||data.locator.length>300||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>2000||data.confirm!==true)throw Error('Completa clasificación, páginas, constancia y confirmación');
    body={...body,request_id:data.request_id,previous_id:data.previous_id,fingerprint:data.fingerprint,document_kind:data.document_kind,match_status:data.match_status,locator:data.locator.trim(),note:data.note.trim(),confirm:true};
   }
   const result=await api('/rest/v1/rpc/lt43_document_classification',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='get'&&(result?.document?.id!==data.document_id||!uuidPattern.test(result.document.case_id)||!/^[a-f0-9]{32}$/.test(result.fingerprint)||typeof result.can_classify!=='boolean'||typeof result.docket_consistent!=='boolean'||!Array.isArray(result.versions)||result.versions.length>20||result.versions.some(v=>!uuidPattern.test(v.id)||!Number.isInteger(v.revision)||v.revision<1||!Number.isFinite(Date.parse(v.created_at)))))throw Error('Clasificación no disponible');
   if(action==='save'&&(result?.completed!==true||result.id!==data.request_id))throw Error('No se confirmó la clasificación');return result;
  },
  async reviewQueue(action,data={}){
   if(!['summary','list'].includes(action)||!data||typeof data!=='object'||Array.isArray(data))throw Error('Consulta de cotejo inválida');
   let body={};
   if(action==='list'){
    if(!['all','pending','sentencia','notificacion','candidato','need_review','reviewed','observed','sheet_pending','storage_missing','docket_mismatch'].includes(data.filter)||typeof data.query!=='string'||data.query.length>180)throw Error('Filtros de cotejo inválidos');
    if(data.after!==null&&data.after!==undefined)chatUuid(data.after);body={filter:data.filter,query:data.query.trim(),after:data.after||null};
   }
   const result=await api('/rest/v1/rpc/lt42_review_queue',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='summary'){
    if(['total','sentences','notifications','to_classify','pages','with_review','review_pending','with_sheet','with_object','docket_mismatch'].some(k=>!Number.isSafeInteger(result?.[k])||result[k]<0)||typeof result.consulted_at!=='string'||!Number.isFinite(Date.parse(result.consulted_at)))throw Error('Resumen de cotejo no disponible');
   }else if(!Array.isArray(result)||result.length>21||result.some(r=>!uuidPattern.test(r.id)||!uuidPattern.test(r.case_id)||!uuidPattern.test(r.firm_id)||!Array.isArray(r.pending)||r.pending.some(f=>typeof f!=='string')||!Number.isSafeInteger(r.size_bytes)||r.size_bytes<1||!Number.isSafeInteger(r.page_count)||r.page_count<1||!/^[a-f0-9]{64}$/.test(r.sha256)||['storage_object_present','docket_consistent','review_current','sheet_current','can_review'].some(k=>typeof r[k]!=='boolean')||['case_label','title','source_docket','source_court','source_url','bucket_id','object_path','document_kind'].some(k=>typeof r[k]!=='string')||!Number.isFinite(Date.parse(r.downloaded_at))))throw Error('Listado de cotejo no disponible');
   return result;
  },
  async operations(action,data={}){
   if(!['summary','list'].includes(action)||!data||typeof data!=='object')throw Error('Consulta operativa inválida');
   let body={};
   if(action==='list'){
    if(!['all','pending','sin_radicado','sin_juzgado','sin_ciudad','sin_partes','sin_cuantia','sin_seguimiento','responsable_no_habilitado','sin_pdf','ficha_por_revisar','seguimiento_por_revisar','radicado_invalido','radicado_repetido','sin_fila_origen'].includes(data.filter)||typeof data.query!=='string'||data.query.length>180)throw Error('Filtros operativos inválidos');
    if(data.after!==null&&data.after!==undefined)chatUuid(data.after);body={filter:data.filter,query:data.query.trim(),after:data.after||null};
   }
   const result=await api('/rest/v1/rpc/lt41_operations',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='summary'){
    if(['total','with_pending','with_parties','with_amount_status','with_followup','with_eligible_responsible','with_pdfs','pdfs','with_changed_sources'].some(k=>!Number.isSafeInteger(result?.[k])||result[k]<0)||typeof result.consulted_at!=='string'||!Number.isFinite(Date.parse(result.consulted_at)))throw Error('Resumen operativo no disponible');
   }else if(!Array.isArray(result)||result.length>21||result.some(r=>!uuidPattern.test(r.case_id)||!Array.isArray(r.pending)||!Array.isArray(r.dockets)||!Number.isSafeInteger(r.parties_count)||r.parties_count<0||!Number.isSafeInteger(r.archived_pdfs)||r.archived_pdfs<0||typeof r.responsible_eligible!=='boolean'))throw Error('Listado operativo no disponible');
   return result;
  },
  async caseFollowup(action,data={}){
   if(!['get','save'].includes(action)||!data||typeof data!=='object')throw Error('Operación de seguimiento inválida');
   chatUuid(data.case_id);let body={case_id:data.case_id};
   if(action==='save'){
    chatUuid(data.request_id);chatUuid(data.responsible_id);if(data.previous_id!==null)chatUuid(data.previous_id);
    if(!/^[a-f0-9]{32}$/.test(data.fingerprint)||typeof data.procedural_state!=='string'||data.procedural_state.trim().length<2||data.procedural_state.length>180
     ||!isIsoDay(data.as_of)||typeof data.next_step!=='string'||data.next_step.length>1200
     ||typeof data.locator!=='string'||data.locator.trim().length<2||data.locator.length>300||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>2000||data.confirm!==true)throw Error('Completa responsable, estado, fecha, fuente y confirmación');
    body={...body,request_id:data.request_id,previous_id:data.previous_id,fingerprint:data.fingerprint,responsible_id:data.responsible_id,procedural_state:data.procedural_state.trim(),as_of:data.as_of,next_step:data.next_step.trim(),locator:data.locator.trim(),note:data.note.trim(),confirm:true};
   }
   const result=await api('/rest/v1/rpc/lt40_case_followup',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='get'&&(result?.case_id!==data.case_id||!Array.isArray(result.versions)||result.versions.length>20||!Array.isArray(result.candidates)||result.candidates.some(c=>!uuidPattern.test(c.user_id)||typeof c.display_name!=='string')))throw Error('Seguimiento de expediente no disponible');
   if(action==='save'&&(result?.completed!==true||result.id!==data.request_id))throw Error('No se confirmó el seguimiento');
   return result;
  },
  async caseProfile(action,data={}){
   if(!['get','save'].includes(action)||!data||typeof data!=='object')throw Error('Operación de ficha inválida');
   chatUuid(data.case_id);let body={case_id:data.case_id};
   if(action==='save'){
    chatUuid(data.request_id);if(data.previous_id!==null)chatUuid(data.previous_id);
    if(!/^[a-f0-9]{32}$/.test(data.fingerprint)||typeof data.locator!=='string'||data.locator.trim().length<2||data.locator.length>300
     ||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>2000||data.confirm!==true)throw Error('Completa la fuente, la constancia y la confirmación');
    body={...body,request_id:data.request_id,previous_id:data.previous_id,fingerprint:data.fingerprint,profile:normalizeCaseProfile(data.profile),locator:data.locator.trim(),note:data.note.trim(),confirm:true};
   }
   const result=await api('/rest/v1/rpc/lt39_case_profile',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='get'){
    if(result?.case_id!==data.case_id||!Array.isArray(result.versions)||result.versions.length>20)throw Error('Ficha de expediente no disponible');
    for(const version of result.versions)normalizeCaseProfile(version.profile);
   }else if(result?.completed!==true||result.id!==data.request_id)throw Error('No se confirmó la ficha');
   return result;
  },
  async registryCorrection(action,data={}){
   if(!['history','correct'].includes(action)||!data||typeof data!=='object')throw Error('Operación de corrección inválida');
   chatUuid(data.case_id);let body={case_id:data.case_id};
   if(action==='correct'){
    chatUuid(data.request_id);if(data.previous_id!==null)chatUuid(data.previous_id);
    if(!/^[a-f0-9]{32}$/.test(data.fingerprint)||typeof data.court!=='string'||data.court.length>500||typeof data.city!=='string'||data.city.length>180
     ||typeof data.locator!=='string'||data.locator.trim().length<2||data.locator.length>300||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>2000||data.confirm!==true)throw Error('Completa los datos, la fuente y la confirmación');
    body={...body,request_id:data.request_id,previous_id:data.previous_id,fingerprint:data.fingerprint,court:data.court.trim(),city:data.city.trim(),locator:data.locator.trim(),note:data.note.trim(),confirm:true};
   }
   const result=await api('/rest/v1/rpc/lt38_registry',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='history'&&(!Array.isArray(result)||result.length>20))throw Error('Historial de correcciones no disponible');
   if(action==='correct'&&(result?.completed!==true||result.id!==data.request_id))throw Error('No se confirmó la corrección');
   return result;
  },
  async processQuality(action,data={}){
   if(!['summary','list','detail','review'].includes(action)||!data||typeof data!=='object')throw Error('Operación de revisión inválida');
   let body={};
   if(action==='list'){
    if(!['all','issues','sin_radicado','sin_juzgado','sin_ciudad','radicado_invalido','radicado_repetido','sin_fila_origen'].includes(data.filter)||typeof data.query!=='string'||data.query.length>180)throw Error('Filtros de calidad inválidos');
    if(data.after!==null&&data.after!==undefined)chatUuid(data.after);
    body={filter:data.filter,query:data.query.trim(),after:data.after||null};
   }else if(['detail','review'].includes(action)){
    chatUuid(data.case_id);body={case_id:data.case_id};
    if(action==='review'){
     chatUuid(data.request_id);if(data.previous_id!==null)chatUuid(data.previous_id);
     if(!/^[a-f0-9]{32}$/.test(data.fingerprint)||!['revisar_origen','corregir_datos','datos_contrastados'].includes(data.state)
      ||typeof data.locator!=='string'||data.locator.trim().length<2||data.locator.length>300
      ||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>2000||data.confirm!==true)throw Error('Completa la fuente, la constancia y la confirmación');
     body={...body,request_id:data.request_id,previous_id:data.previous_id,fingerprint:data.fingerprint,state:data.state,locator:data.locator.trim(),note:data.note.trim(),confirm:true};
    }
   }
   const result=await api('/rest/v1/rpc/lt37_quality',{method:'POST',body:{p_action:action,p_data:body}});
   if(action==='list'&&(!Array.isArray(result)||result.length>21))throw Error('Listado de calidad no disponible');
   if(action==='summary'&&['total','with_issues','sin_radicado','sin_juzgado','sin_ciudad','radicado_invalido','radicado_repetido','sin_fila_origen','with_current_review'].some(key=>!Number.isSafeInteger(result?.[key])||result[key]<0))throw Error('Resumen de calidad no disponible');
   if(action==='detail'&&(result?.case?.case_id!==data.case_id||!Array.isArray(result.reviews)||result.reviews.length>20))throw Error('Expediente de revisión no disponible');
   if(action==='review'&&(result?.completed!==true||result.id!==data.request_id))throw Error('No se confirmó la constancia');
   return result;
  },
  async teamAccess(action,data={}){
   if(!['list','history','set_active'].includes(action))throw Error('Operación de equipo inválida');
   if(['list','history'].includes(action)){
    if(!Number.isInteger(data.page)||data.page<0||data.page>999)throw Error('Página de equipo inválida');
   }else{
    chatUuid(data.request_id);chatUuid(data.user_id);
    if(typeof data.active!=='boolean'||typeof data.previous_active!=='boolean'||data.active===data.previous_active
     ||typeof data.note!=='string'||data.note.trim().length<5||data.note.length>1500||data.confirm!==true)throw Error('Confirma el cambio y registra su motivo');
   }
   const result=await api('/rest/v1/rpc/lt36_team_access',{method:'POST',body:{p_action:action,p_data:data}});
   if(['list','history'].includes(action)){
    if(!Array.isArray(result)||result.length>21)throw Error('Listado de equipo no disponible');
   }else if(result?.completed!==true||!uuidPattern.test(result.change_id))throw Error('No se confirmó el cambio de acceso');
   return result;
  },
  async trackTime(action,data={}){
   if(!['active','history','start','pause','resume','finish'].includes(action))throw Error('Operación de tiempos inválida');
   if(action==='start'){
    chatUuid(data.id);chatUuid(data.case_id);
    if(typeof data.activity!=='string'||data.activity.trim().length<3||data.activity.length>250||typeof data.billable!=='boolean')throw Error('Completa la actividad y el expediente');
   }else if(['pause','resume','finish'].includes(action)){
    chatUuid(data.id);
    if(!Number.isInteger(data.revision)||data.revision<1||data.revision>999999999)throw Error('Actualiza el cronómetro');
   }else if(action==='history'&&(!Number.isInteger(data.page)||data.page<0||data.page>999||typeof data.team!=='boolean'))throw Error('Filtro de historial inválido');
   const result=await api('/rest/v1/rpc/lt34_times',{method:'POST',body:{p_action:action,p_data:data}});
   if(action==='history'){
    if(!Array.isArray(result)||result.length>21)throw Error('Historial de tiempos no disponible');
   }else if(result!==null||action!=='active'){
    if(!result||!uuidPattern.test(result.id)||!['running','paused','finished'].includes(result.status)||!Number.isSafeInteger(result.elapsed_ms)||result.elapsed_ms<0||!Number.isInteger(result.revision))throw Error('Cronómetro no disponible');
   }
   return result;
  },
  async termCalculation(action,data={}){
   if(!['catalog','preview','save','list','detail','approve','cancel'].includes(action)||!data||typeof data!=='object')throw Error('Operación de términos inválida');
   const body={...data};
   if(['preview','save','list'].includes(action))chatUuid(data.case_id);
   if(['preview','save'].includes(action))body.params=normalizeTermInput(data.params);
   if(action==='save')chatUuid(data.request_id);
   if(['detail','approve','cancel'].includes(action))chatUuid(data.proposal_id);
   if(['save','approve','cancel'].includes(action)&&!/^[a-f0-9]{64}$/.test(data.fingerprint))throw Error('Vuelve a abrir o calcular la propuesta');
   if(['approve','cancel'].includes(action)&&(!Number.isInteger(data.revision)||data.revision<1||typeof data.note!=='string'||data.note.trim().length<10||data.note.length>1500||data.confirm_review!==true))throw Error('Confirma la revisión y deja constancia');
   if(action==='list'&&data.page!==undefined&&(!Number.isInteger(data.page)||data.page<0||data.page>10000))throw Error('Página inválida');
   const result=await api('/rest/v1/rpc/lt27_terms',{method:'POST',body:{p_action:action,p_data:body}});
   if(['list','catalog'].includes(action)){if(!Array.isArray(result)||result.length>(action==='list'?21:10))throw Error('Listado de cálculos no disponible');}
   else if(!/^[a-f0-9]{64}$/.test(result?.fingerprint)||!isIsoDay(result.result?.due_on)||!Array.isArray(result.result?.steps)||result.result.steps.length>540)throw Error('Cálculo no disponible');
   return result;
  },
  async judicialArchiveLinks(watchId,fileIds){
   chatUuid(watchId);if(!Array.isArray(fileIds)||fileIds.length>20)throw Error('Selecciona hasta 20 PDF');fileIds.forEach(chatUuid);
   const rows=await api('/rest/v1/rpc/lt26_archive',{method:'POST',body:{p_action:'links',p_data:{watch_id:watchId,file_ids:fileIds}}});
   if(!Array.isArray(rows)||rows.length>20||rows.some(r=>r.watch_id!==watchId||!fileIds.includes(r.file_id)||!uuidPattern.test(r.document_id)||r.state!=='complete'))throw Error('Estado del archivo no disponible');return rows;
  },
  async incorporateJudicialFile(input){
   for(const key of ['request_id','file_id'])chatUuid(input?.[key]);
   if(!/^[a-f0-9]{64}$/.test(input.sha256)||!Number.isInteger(input.size_bytes)||input.size_bytes<8||input.size_bytes>5242880||!['sentencia','auto','notificacion','candidato'].includes(input.document_kind)||!Number.isInteger(input.page_count)||input.page_count<1||input.page_count>10000||input.confirm_original!==true||![['title',3,250],['locator',2,250],['note',10,1500]].every(([k,min,max])=>typeof input[k]==='string'&&input[k].trim().length>=min&&input[k].length<=max))throw Error('Completa clasificación, páginas, constancia y confirmación del original');
   const result=await api('/functions/v1/lt26-incorporate-pdf',{method:'POST',body:input});
   if(result.job_id!==input.request_id||result.file_id!==input.file_id||result.sha256!==input.sha256||result.state!=='complete'||!uuidPattern.test(result.case_id)||!uuidPattern.test(result.document_id))throw Error('No se pudo confirmar la incorporación');return result;
  },
  async getImportedCase(caseId){
   chatUuid(caseId);const rows=await api('/rest/v1/lt11_case_registry?select=case_id,claimant_label,retrieval_note&case_id=eq.'+encode(caseId)+'&limit=1');
   if(rows[0]?.case_id!==caseId)throw Error('Expediente importado no disponible');return rows[0];
  },
  async judicialSync(action,data={}){
   if(!['eligible','list','create','detail','request','confirm','schedule','reset_identity','changes','files','review'].includes(action)||!data||typeof data!=='object')throw Error('Operación de seguimiento inválida');
   if(data.page!==undefined&&(!Number.isInteger(data.page)||data.page<0||data.page>10000))throw Error('Página inválida');
   for(const k of ['case_id','watch_id','request_id','change_id','candidate_run'])if(data[k]!==undefined)chatUuid(data[k]);
   if(['detail','request','confirm','schedule','reset_identity','changes','files','review'].includes(action)&&!data.watch_id)throw Error('Selecciona un seguimiento');
   if(action==='request'&&!data.request_id)throw Error('Falta el identificador de solicitud');
   if(action==='create'&&(!data.case_id||!/^\d{23}$/.test(data.docket)))throw Error('Selecciona expediente y radicado completo');
   if(['create','confirm','schedule','reset_identity','review'].includes(action)&&(typeof data.note!=='string'||data.note.trim().length<5||data.note.length>1500))throw Error('Registra una constancia');
   if(['confirm','schedule','reset_identity','review'].includes(action)&&(!Number.isInteger(data.revision)||data.revision<1))throw Error('Revisión inválida');
   if(action==='confirm'&&(!data.candidate_run||!/^[1-9][0-9]{0,19}$/.test(data.remote_id)||data.confirm_identity!==true))throw Error('Confirma la identidad en la fuente');
   if(action==='schedule'&&typeof data.enabled!=='boolean')throw Error('Selecciona activar o pausar');
   if(action==='review'&&(!data.change_id||!['cotejada','observada'].includes(data.state)||data.confirm_original!==true))throw Error('Confirma el cotejo del original');
   const r=await api('/rest/v1/rpc/lt25_sync',{method:'POST',body:{p_action:action,p_data:data}});if(['eligible','list','changes','files'].includes(action)&&(!Array.isArray(r)||r.length>(action==='eligible'?51:21)))throw Error('Listado de seguimiento no disponible');return r;
  },
  async downloadJudicialFile(file){
   if(!file||!uuidPattern.test(file.id)||!uuidPattern.test(file.watch_id)||!/^\d{1,20}$/.test(file.remote_id)||!/^[a-f0-9]{64}$/.test(file.sha256)||!Number.isSafeInteger(file.size_bytes)||file.size_bytes<8||file.size_bytes>5*1024*1024||typeof file.object_path!=='string'||!new RegExp('^[0-9a-f-]{36}/'+file.watch_id+'/'+file.id+'/attachment\\.pdf$').test(file.object_path)||file.available!==true)throw Error('Metadatos de archivo inválidos');
   await refreshIfNeeded();const r=await fetchFn(config.url+'/storage/v1/object/authenticated/777-legaltech-sync/'+file.object_path,{headers:{apikey:config.publishableKey,Authorization:'Bearer '+requireSession(session)}});if(!r.ok)throw Error('Archivo no disponible para tu cuenta');
   const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length!==file.size_bytes||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('El tamaño o formato del PDF no coincide');const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');if(sha!==file.sha256)throw Error('La huella del PDF no coincide');return {blob:new Blob([bytes],{type:'application/pdf'}),filename:'origen-'+file.remote_id+'-'+file.id+'.pdf'};
  },
  async listClientLinks({clientId=null,page=0}={}){if(clientId!==null)chatUuid(clientId);if(!Number.isInteger(page)||page<0||page>10000)throw Error('Página inválida');const r=await api('/rest/v1/rpc/lt24_links',{method:'POST',body:{p_action:'list',p_data:{client_id:clientId,page}}});if(!Array.isArray(r)||r.length>21)throw Error('Enlaces no disponibles');return r;},
  async cancelClientLink({requestId,note}){chatUuid(requestId);if(typeof note!=='string'||note.trim().length<5||note.length>1500)throw Error('Registra la constancia de cancelación');const r=await api('/rest/v1/rpc/lt24_links',{method:'POST',body:{p_action:'cancel',p_data:{request_id:requestId,note:note.trim()}}});if(r.cancelled!==true)throw Error('No se confirmó la cancelación');return r;},
  async createClientLink({requestId,clientId,displayName,email,kind,note,confirmDelivery=false}){
   chatUuid(requestId);chatUuid(clientId);if(typeof email!=='string'||email.trim().length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||typeof displayName!=='string'||displayName.trim().length<2||displayName.length>180||typeof note!=='string'||note.trim().length<5||note.length>1500||!['invite','recovery'].includes(kind)||confirmDelivery!==true)throw Error('Completa destinatario, cliente, constancia y confirmación de entrega privada');
   await refreshIfNeeded();const r=await fetchFn(config.url+'/functions/v1/lt24-client-links',{method:'POST',headers:jsonHeaders(config.publishableKey,requireSession(session)),body:JSON.stringify({request_id:requestId,client_id:clientId,display_name:displayName.trim(),email:email.trim().toLowerCase(),kind,note:note.trim(),confirm_delivery:true}),signal:AbortSignal.timeout(55000)});const v=await parseResponse(r);
   const prefix='https://lex777-piloto-20261029.yimisfontalvo12.chatgpt.site/acceso-cliente.html#request='+requestId+'&key=';
   if(v.request_id!==requestId||v.email!==email.trim().toLowerCase()||v.kind!==kind||v.delivery!=='manual'||typeof v.link!=='string'||!v.link.startsWith(prefix)||!/^[A-Za-z0-9_-]{43}$/.test(v.link.slice(prefix.length))||!Number.isFinite(Date.parse(v.expires_at))||!Number.isFinite(Date.parse(v.view_until))||Date.parse(v.view_until)<=Date.now()||Date.parse(v.expires_at)<Date.parse(v.view_until))throw Error('No se confirmó un enlace privado válido para esta solicitud');return v;
  },
  async listClientAccesses({clientId=null,query='',page=0}={}){if(clientId!==null)chatUuid(clientId);if(typeof query!=='string'||query.length>180||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtro de accesos inválido');const rows=await api('/rest/v1/rpc/lt23_accounts',{method:'POST',body:{p_action:'list',p_data:{client_id:clientId,query:query.trim(),page}}});if(!Array.isArray(rows)||rows.length>21)throw Error('Listado de accesos no disponible');return rows;},
  async listClientAccessJobs(clientId=null){if(clientId!==null)chatUuid(clientId);const rows=await api('/rest/v1/rpc/lt23_accounts',{method:'POST',body:{p_action:'jobs',p_data:{client_id:clientId}}});if(!Array.isArray(rows)||rows.length>20)throw Error('Solicitudes de acceso no disponibles');return rows;},
  async createTestClientAccess(){throw Error('La creación de cuentas de prueba está retirada. Utiliza una invitación privada para una cuenta real.');},
  async listChatCases(){const rows=await chat('cases');if(!Array.isArray(rows)||rows.length>10000)throw Error('Expedientes del chat no disponibles');return rows;},
  async listChats({caseId=null,page=0}={}){if(caseId!==null)chatUuid(caseId);if(!Number.isInteger(page)||page<0||page>10000)throw Error('Página de chat inválida');const rows=await chat('list',{case_id:caseId,page});if(!Array.isArray(rows)||rows.length>21)throw Error('Conversaciones no disponibles');return rows;},
  async createChat({caseId,kind,classification,title,requestId}){chatUuid(caseId);chatUuid(requestId);if(!['interno','cliente'].includes(kind)||!['administrativo','trabajo','reservado','secreto_profesional','compartido'].includes(classification)||(kind==='cliente')!==(classification==='compartido')||typeof title!=='string'||title.trim().length<3||title.trim().length>180)throw Error('Complete el título y la audiencia de la conversación');return chat('create',{case_id:caseId,kind,classification,title:title.trim(),request_id:requestId});},
  async getChat(threadId){const value=await chat('get',{thread_id:chatUuid(threadId)});if(value?.thread?.id!==threadId||!Array.isArray(value.members))throw Error('Conversación no disponible');return value;},
  async listChatCandidates(threadId){return chat('candidates',{thread_id:chatUuid(threadId)});},
  async changeChatMember({threadId,userId,active,revision,note,confirmHistory=false}){chatUuid(threadId);chatUuid(userId);if(typeof active!=='boolean'||!Number.isInteger(revision)||revision<1||typeof note!=='string'||note.trim().length<5||note.trim().length>1500||active&&confirmHistory!==true)throw Error('Registre la constancia y confirme el acceso al historial');return chat('member',{thread_id:threadId,user_id:userId,active,revision,note:note.trim(),confirm_history:confirmHistory});},
  async closeChat({threadId,closed,revision,note}){chatUuid(threadId);if(typeof closed!=='boolean'||!Number.isInteger(revision)||revision<1||typeof note!=='string'||note.trim().length<5||note.trim().length>1500)throw Error('Registre la constancia del cierre o reapertura');return chat('close',{thread_id:threadId,active:!closed,revision,note:note.trim()});},
  async listChatHistory(threadId,page=0){chatUuid(threadId);if(!Number.isInteger(page)||page<0||page>10000)throw Error('Página inválida');return chat('history',{thread_id:threadId,page});},
  async listChatMessages({threadId,before=null,after=null}){chatUuid(threadId);if(before!==null&&(!Number.isSafeInteger(before)||before<1)||after!==null&&(!Number.isSafeInteger(after)||after<0)||before!==null&&after!==null)throw Error('Cursor de mensajes inválido');const rows=await chat('messages',{thread_id:threadId,before,after});if(!Array.isArray(rows)||rows.length>51||rows.some(r=>r.thread_id!==threadId))throw Error('Mensajes no corresponden a la conversación');return rows;},
  async markChatRead({threadId,seq}){chatUuid(threadId);if(!Number.isSafeInteger(seq)||seq<1)throw Error('Mensaje de lectura inválido');return chat('read',{thread_id:threadId,seq});},
  async sendChatMessage({threadId,body='',fileId=null,requestId,confirmShare=false}){chatUuid(threadId);chatUuid(requestId);if(fileId!==null)chatUuid(fileId);if(typeof body!=='string'||body.trim().length>5000||!body.trim()&&!fileId)throw Error('Escribe un mensaje o adjunta un archivo');const row=await chat('send',{thread_id:threadId,body:body.trim(),file_id:fileId,request_id:requestId,confirm_share:confirmShare===true});if(row?.thread_id!==threadId||row.created_by!==session?.user.id||row.request_id!==requestId)throw Error('No se pudo confirmar el envío');return row;},
  async uploadChatFile({threadId,fileId,file}){
   chatUuid(threadId);chatUuid(fileId);const metadata=await inspectChatFile(file);
   const record=await chat('prepare_file',{thread_id:threadId,file_id:fileId,...metadata});
   if(record?.id!==fileId||record.thread_id!==threadId||record.sha256!==metadata.sha256||record.size_bytes!==metadata.size_bytes||record.mime_type!==metadata.mime_type||record.created_by!==session?.user.id||record.object_path!==`${record.firm_id}/${threadId}/${record.created_by}/${fileId}/attachment.${({'application/pdf':'pdf','text/plain':'txt','image/png':'png','image/jpeg':'jpg'})[record.mime_type]}`)throw Error('Adjunto no corresponde a esta carga');
   await refreshIfNeeded();let uploadError=null;
   try{const response=await fetchFn(config.url+'/storage/v1/object/777-legaltech-chat/'+record.object_path.split('/').map(encode).join('/'),{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+requireSession(session),'Content-Type':metadata.mime_type,'x-upsert':'false'},body:file});if(!response.ok)uploadError=Error('No se confirmó la carga del archivo');}catch(e){uploadError=e;}
   try{await this.downloadChatFile({threadId,fileId});}catch(e){throw uploadError||e;}
   return record;
  },
  async downloadChatFile({threadId,fileId}){
   chatUuid(threadId);chatUuid(fileId);const f=await chat('file',{thread_id:threadId,file_id:fileId});
   if(f?.id!==fileId||f.thread_id!==threadId||!Number.isInteger(f.size_bytes)||f.size_bytes<1||f.size_bytes>5242880||!/^[a-f0-9]{64}$/.test(f.sha256)||typeof f.object_path!=='string'||f.object_path!==`${f.firm_id}/${threadId}/${f.created_by}/${fileId}/attachment.${({'application/pdf':'pdf','text/plain':'txt','image/png':'png','image/jpeg':'jpg'})[f.mime_type]}`)throw Error('Metadatos del adjunto inválidos');
   await refreshIfNeeded();const r=await fetchFn(config.url+'/storage/v1/object/authenticated/777-legaltech-chat/'+f.object_path.split('/').map(encode).join('/'),{headers:{apikey:config.publishableKey,Authorization:'Bearer '+requireSession(session)}});
   if(!r.ok)throw Error('Adjunto no disponible; actualiza los permisos de la conversación');const bytes=await r.arrayBuffer();
   if(bytes.byteLength!==f.size_bytes)throw Error('El tamaño del adjunto no coincide');const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');if(hash!==f.sha256)throw Error('La huella SHA-256 del adjunto no coincide');
   return {blob:new Blob([bytes],{type:'application/octet-stream'}),filename:f.filename,verified:true};
  },
  async listClientChatAccounts(clientId){return chat('accounts',{client_id:chatUuid(clientId)});},
  async linkClientChatAccount({clientId,email,displayName,active,note}){chatUuid(clientId);if(typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email)||email.length>254||typeof displayName!=='string'||displayName.trim().length<2||displayName.trim().length>180||typeof active!=='boolean'||typeof note!=='string'||note.trim().length<5||note.trim().length>1500)throw Error('Complete la cuenta, el nombre, el estado y la constancia');return chat('link_account',{client_id:clientId,email:email.trim(),display_name:displayName.trim(),active,note:note.trim()});},
  async listAccessEvents({from,until,stage=null,userId=null,page=0}){
   if(!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(until))||Date.parse(until)<=Date.parse(from)||Date.parse(until)-Date.parse(from)>93*86400000||stage!==null&&!['portal_open','workspace_enter'].includes(stage)||userId!==null&&!uuidPattern.test(userId)||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtros de acceso inválidos');
   const rows=await api('/rest/v1/rpc/lt21_access_report',{method:'POST',body:{p_from:from,p_until:until,p_stage:stage,p_user:userId,p_page:page}});
   if(!Array.isArray(rows)||rows.length>51)throw Error('Reporte de accesos no disponible');return rows;
  },
  async listDrafts({caseId,stage=null,query='',page=0}){
   if(!uuidPattern.test(caseId)||stage!==null&&!['borrador','en_revision','aprobado','observado'].includes(stage)||typeof query!=='string'||query.length>180||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtro de escritos inválido');
   return api('/rest/v1/rpc/lt20_list_drafts',{method:'POST',body:{p_case:caseId,p_stage:stage,p_query:query.trim(),p_page:page}});
  },
  async getDraft(draftId){if(!uuidPattern.test(draftId))throw Error('Escrito inválido');const result=await api('/rest/v1/rpc/lt20_get_draft',{method:'POST',body:{p_draft:draftId}});if(!result?.version||result.version.draft_id!==draftId)throw Error('Escrito no disponible');return result;},
  async listDraftHistory(draftId){
   if(!uuidPattern.test(draftId))throw Error('Escrito inválido');let all=[];
   for(let offset=0;offset<10000;offset+=100){const rows=await api('/rest/v1/lt20_draft_versions?draft_id=eq.'+encode(draftId)+'&order=revision.desc&limit=100&offset='+offset);all.push(...rows);if(rows.length<100)return all;}throw Error('Demasiadas versiones del escrito');
  },
  async saveDraft({draftId=null,previousId=null,caseId,classification,templateKey,title,body,sourceRefs=[],stage='borrador',note,reviewNote=null,reviewConfirmed=false}){
   const bounded=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max;
   const kinds=['expediente','documento','texto','texto_importado','actuacion','termino','tarea','faltante','ficha','cita'];
   if(![caseId,...[draftId,previousId].filter(Boolean)].every(v=>uuidPattern.test(v))||Boolean(draftId)!==Boolean(previousId)||!['administrativo','trabajo','reservado','secreto_profesional'].includes(classification)||!['memorial','solicitud_documentos','informe_interno','libre'].includes(templateKey)||!bounded(title,3,250)||!bounded(body,20,60000)||!bounded(note,5,2000)||!['borrador','en_revision','aprobado','observado'].includes(stage)||!Array.isArray(sourceRefs)||sourceRefs.length>20||sourceRefs.some(r=>!/^F[1-9][0-9]{0,3}$/.test(r.label)||!kinds.includes(r.kind)||!uuidPattern.test(r.source_id)||typeof r.quote!=='string'||r.quote.length>3000))throw Error('Complete contenido, reserva, constancia y fuentes del escrito');
   if(['aprobado','observado'].includes(stage)&&!bounded(reviewNote,15,2000)||stage==='aprobado'&&reviewConfirmed!==true)throw Error('Registre el cotejo del abogado y su confirmación');
   const rows=await api('/rest/v1/lt20_draft_versions',{method:'POST',headers:{Prefer:'return=representation'},body:{case_id:caseId,classification,template_key:templateKey,title:title.trim(),body:body.trim(),source_refs:sourceRefs.map(r=>({label:r.label,kind:r.kind,source_id:r.source_id,quote:r.quote})),stage,change_note:note.trim(),review_note:reviewNote,review_confirmed:reviewConfirmed===true,...(draftId?{draft_id:draftId,previous_id:previousId}:{})}});
   if(!rows[0])throw Error('No se pudo guardar el escrito');return rows[0];
  },
  async exportDraft({versionId,approved=false}){if(!uuidPattern.test(versionId)||typeof approved!=='boolean')throw Error('Exportación de escrito inválida');const result=await api('/rest/v1/rpc/lt20_export_draft',{method:'POST',body:{p_version:versionId,p_approved:approved}});if(result?.version?.id!==versionId||result.approved_export!==approved)throw Error('La exportación no corresponde a la versión solicitada');return result;},
  async queryCaseEvidence({caseId,mode='resumen',query='',page=0}){
   if(!uuidPattern.test(caseId)||!['resumen','pendientes','actuaciones','documentos','decision','buscar'].includes(mode)||typeof query!=='string'||query.length>300||!Number.isInteger(page)||page<0||page>10000)throw Error('Consulta del asistente inválida');
   const result=await api('/rest/v1/rpc/lt19_query_evidence',{method:'POST',body:{p_case:caseId,p_mode:mode,p_query:query.trim(),p_page:page}});
   if(result?.case_id!==caseId||!Array.isArray(result.rows)||result.rows.length>21)throw Error('Respuesta del asistente no corresponde al expediente');return result;
  },
  async getCaseEvidenceSource({caseId,kind,sourceId}){
   if(![caseId,sourceId].every(v=>uuidPattern.test(v))||!['expediente','documento','texto','texto_importado','actuacion','termino','tarea','faltante','ficha','cita'].includes(kind))throw Error('Fuente del asistente inválida');
   const result=await api('/rest/v1/rpc/lt19_evidence_source',{method:'POST',body:{p_case:caseId,p_kind:kind,p_source:sourceId}});
   if(!result||result.metadata?.case_id!==caseId||result.source_id!==sourceId||result.kind!==kind)throw Error('Fuente no disponible o desactualizada; actualice la consulta');return result;
  },
  async downloadEvidenceDocument(args){
   const source=await this.getCaseEvidenceSource(args),m=source.metadata;
   if(!['documento','texto','texto_importado'].includes(source.kind))throw Error('Esta fuente no es un archivo');
   if(m.file_id){
    const rows=await api('/rest/v1/lt6_documents?select=id,firm_id,case_id,title,classification,object_path,sha256,size_bytes,mime_type&id=eq.'+encode(m.file_id));const d=rows[0];
    if(d?.case_id!==args.caseId||d.sha256!==m.sha256)throw Error('Archivo no corresponde a la fuente');return {...await this.downloadDocument(d),filename:d.object_path.split('/').pop()};
   }
   if(m.judgment_id){
    const rows=await api('/rest/v1/lt11_judgments?select=id,firm_id,case_id,bucket_id,object_path,sha256,size_bytes,storage_status&id=eq.'+encode(m.judgment_id));const d=rows[0];
    if(d?.case_id!==args.caseId||d.sha256!==m.sha256)throw Error('Archivo no corresponde a la fuente');return {...await this.downloadImportedJudgment(d),filename:d.object_path.split('/').pop()};
   }
   throw Error('Fuente sin archivo disponible');
  },
  async getAccessProfile(){return api('/rest/v1/rpc/lt17_access_profile',{method:'POST',body:{}});},
  async listMarketing({stage=null,query='',followup='todos',page=0}={}){
   if(!['todos','hoy','vencidos','sin_fecha'].includes(followup)||stage!==null&&!['nuevo','contactado','evaluacion','contratado','descartado'].includes(stage)||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtro de Marketing inválido');
   return api('/rest/v1/rpc/lt18_list_marketing',{method:'POST',body:{p_stage:stage,p_query:String(query).trim().slice(0,180),p_followup:followup,p_page:page}});
  },
  async listMarketingHistory(intakeId){
   if(!uuidPattern.test(intakeId))throw Error('Registro de Marketing inválido');let all=[];
   for(let offset=0;offset<10000;offset+=100){const rows=await api('/rest/v1/lt17_marketing_versions?intake_id=eq.'+encode(intakeId)+'&order=revision.desc&limit=100&offset='+offset);all.push(...rows);if(rows.length<100)return all;}throw Error('Demasiadas versiones de Marketing');
  },
  async saveMarketing({intakeId=null,previousId=null,contactName,phone='',email='',source,campaign='',receivedOn,stage='nuevo',followUpOn=null,summary,note}){
   const bounded=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max;
   if(![intakeId,previousId].filter(Boolean).every(v=>uuidPattern.test(v))||Boolean(intakeId)!==Boolean(previousId)||!bounded(contactName,2,180)||!bounded(phone,0,60)||!bounded(email,0,254)||(!phone.trim()&&!email.trim())||(email.trim()&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))||!bounded(source,2,80)||!bounded(campaign,0,180)||!isIsoDay(receivedOn)||(followUpOn!==null&&!isIsoDay(followUpOn))||!['nuevo','contactado','evaluacion','contratado','descartado'].includes(stage)||(!intakeId&&stage!=='nuevo')||!bounded(summary,5,3000)||!bounded(note,5,1500))throw Error('Complete contacto, canal, fechas, estado y constancia de Marketing');
   const rows=await api('/rest/v1/lt17_marketing_versions',{method:'POST',headers:{Prefer:'return=representation'},body:{contact_name:contactName.trim(),phone:phone.trim(),email:email.trim(),source:source.trim(),campaign:campaign.trim(),received_on:receivedOn,stage,follow_up_on:followUpOn,summary:summary.trim(),change_note:note.trim(),...(intakeId?{intake_id:intakeId,previous_id:previousId}:{})}});
   if(!rows[0])throw Error('No se pudo guardar Marketing');return rows[0];
  },
  get authenticated(){return Boolean(session);},
  get user(){return session?.user||null;},
  get mfaPending(){return Boolean(preMfa);},
  async signOut(){
   const tok=session?.access_token||preMfa?.access_token;
   session=null;preMfa=null;pendingFactor=null;
   if(tok)try{await auth('/logout',{method:'POST'},tok);}catch{} // siempre limpiar memoria local
  },
  async signIn(email,password){
   if(!email||!password)throw Error('Correo y contraseña requeridos');
   session=null;preMfa=null;pendingFactor=null;
   const result=await auth('/token?grant_type=password',{method:'POST',body:{email,password}});
   if(!result.access_token||!uuidPattern.test(result.user?.id))throw Error('Respuesta de autenticación inválida');
   const user=await verifiedUser(result.access_token,result.user.id);
   preMfa={...result,user};
   // Nunca consultar ninguna tabla legal antes de verificación TOTP.
   const latestUser=await auth('/user',{},result.access_token);
   const all=Array.isArray(latestUser.factors)?latestUser.factors:[];
   const totp=all.find(f=>f.factor_type==='totp'&&f.status==='verified');
   if(totp){
    const challenge=await auth(`/factors/${encode(totp.id)}/challenge`,{method:'POST',body:{}},result.access_token);
    pendingFactor={id:totp.id,challengeId:challenge.id};
    return {stage:'challenge'};
   }
   const enrolled=await auth('/factors',{method:'POST',body:{factor_type:'totp',friendly_name:'777 LEGALTECH'}},result.access_token);
   pendingFactor={id:enrolled.id,challengeId:null};
   return {stage:'enroll',secret:enrolled.totp?.secret||'',uri:enrolled.totp?.uri||'',qrCode:enrolled.totp?.qr_code||''};
  },
  async verifyMfa(code){
   if(!preMfa||!pendingFactor||!/^[0-9]{6}$/.test(String(code)))throw Error('Código TOTP de seis dígitos requerido');
   if(!pendingFactor.challengeId){
    const challenge=await auth(`/factors/${encode(pendingFactor.id)}/challenge`,{method:'POST',body:{}},preMfa.access_token);
    pendingFactor.challengeId=challenge.id;
   }
   const result=await auth(`/factors/${encode(pendingFactor.id)}/verify`,{method:'POST',body:{challenge_id:pendingFactor.challengeId,code:String(code)}},preMfa.access_token);
   return finishMfa(result);
  },
  async caseTitle({action,caseId,revision=null,request=null,expectedTitle=null,title=null,reason=null}){
   if(!uuidPattern.test(caseId)||!['history','save'].includes(action))throw Error('Expediente inválido');
   const body={p_action:action,p_case:caseId};
   if(action==='save'){
    if(!Number.isSafeInteger(revision)||revision<0||!uuidPattern.test(request)||typeof expectedTitle!=='string'||typeof title!=='string'||title.trim().length<2||title.trim().length>250||typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)throw Error('Completa el asunto y el motivo de la corrección');
    Object.assign(body,{p_revision:revision,p_request:request,p_expected_title:expectedTitle,p_title:title.trim(),p_reason:reason.trim()});
   }
   const result=await api('/rest/v1/rpc/lt52_case_title',{method:'POST',body});
   if(!Number.isSafeInteger(result?.revision)||(action==='history'&&(typeof result.title!=='string'||typeof result.editable!=='boolean'||typeof result.imported!=='boolean'||!Array.isArray(result.entries))))throw Error('No se pudo confirmar el asunto del expediente');
   return result;
  },
  async listCases(){let all=[];for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt6_cases?select=id,firm_id,title,specialty,status,owner_id,created_at&order=created_at.desc,id.asc&limit=100&offset='+offset);all.push(...page);if(page.length<100)return all;}throw Error('Hay más de 10000 expedientes; refine la consulta');},
  async listClients(){let all=[];for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt6_clients?select=id,display_name,privacy_basis,created_at&order=created_at.desc,id.asc&limit=100&offset='+offset);all.push(...page);if(page.length<100)return all;}throw Error('Hay más de 10000 clientes; refine la consulta');},
  async listStaff(){return api('/rest/v1/lt6_staff?select=user_id,display_name,role,active&active=eq.true');},
  async listDeadlines(caseId){if(!uuidPattern.test(caseId))throw Error('Expediente inválido'); return api(`/rest/v1/lt6_deadlines?select=*,notification:lt7_events(event_on,summary,evidence:lt6_documents(id,firm_id,case_id,title,object_path,sha256,size_bytes,mime_type)),accountable:lt6_staff!lt48_deadline_accountable_fk(display_name)&case_id=eq.${encode(caseId)}&order=due_on.asc`);},
  async listAllDeadlines(){return api('/rest/v1/lt6_deadlines?select=id,case_id,title,due_on,reviewed_at,completed_at,rule_reference&order=due_on.asc&limit=300');},
  async listDocuments(caseId){if(!uuidPattern.test(caseId))throw Error('Expediente inválido');let all=[];for(let offset=0;offset<10000;offset+=100){const rows=await api(`/rest/v1/lt6_documents?select=id,firm_id,case_id,title,classification,object_path,sha256,size_bytes,mime_type,created_at&case_id=eq.${encode(caseId)}&order=created_at.asc,id.asc&limit=100&offset=${offset}`);all.push(...rows);if(rows.length<100)return all;}throw Error('Demasiados documentos');},
  async addClient({firmId,name,intakeLawyerId=null}) {
   if(!uuidPattern.test(firmId)) throw Error('Firma inválida');
   if(name.trim().length<2) throw Error('Nombre demasiado corto');
   if(intakeLawyerId && !uuidPattern.test(intakeLawyerId))throw Error('UUID del abogado inválido');
   return api('/rest/v1/lt6_clients?select=id,display_name',{method:'POST',headers:{Prefer:'return=representation'},body:{firm_id:firmId,display_name:name.trim(),created_by:session.user.id,privacy_basis:'pendiente',intake_lawyer_id:intakeLawyerId}});
  },
  async addCase({firmId,clientId,title,specialty}) {
   if(!uuidPattern.test(firmId)||!uuidPattern.test(clientId)||title.trim().length<2)throw Error('Datos de expediente inválidos');
   if(!['disciplinario','penal','penal_militar','administrativo','constitucional','seguridad_social','otro'].includes(specialty))throw Error('Especialidad inválida');
   return api('/rest/v1/lt6_cases?select=id,title',{method:'POST',headers:{Prefer:'return=representation'},body:{firm_id:firmId,client_id:clientId,title:title.trim(),specialty,owner_id:session.user.id}});
  },
  async addDeadline({firmId,caseId,title,dueOn,ruleReference,triggerOn=null,notificationId=null}) {
   if(!uuidPattern.test(firmId)||!uuidPattern.test(caseId)||title.trim().length<2||ruleReference.trim().length<2||!validDate(dueOn)) throw Error('Término inválido');
   if(triggerOn!==null&&!validDate(triggerOn))throw Error('Fecha base inválida');
   if(notificationId!==null&&(!uuidPattern.test(notificationId)||!triggerOn||dueOn<triggerOn))throw Error('Seleccione una notificación válida y revise la fecha base y el vencimiento');
   return api('/rest/v1/lt6_deadlines?select=id,title,due_on',{method:'POST',headers:{Prefer:'return=representation'},body:{firm_id:firmId,case_id:caseId,title:title.trim(),due_on:dueOn,trigger_on:triggerOn,notification_id:notificationId,rule_reference:ruleReference.trim(),created_by:session.user.id}});
  },
  async manualDeadline({action,id,revision=null,request=null,triggerOn=null,dueOn=null,reason=null}){
   if(!uuidPattern.test(id)||!['history','review','rectify','close'].includes(action))throw Error('Término manual inválido');
   if(action!=='history'&&(!Number.isSafeInteger(revision)||revision<0))throw Error('Vuelve a abrir la versión vigente del término');
   if(action==='rectify'&&(!uuidPattern.test(request)||!validDate(triggerOn)||!validDate(dueOn)||dueOn<triggerOn||typeof reason!=='string'||reason.trim().length<15||reason.trim().length>500))throw Error('Revisa las fechas y describe el motivo en 15 a 500 caracteres');
   if(action==='close'&&(typeof reason!=='string'||reason.trim().length<5||reason.trim().length>500))throw Error('Registra una constancia de 5 a 500 caracteres');
   const body={p_action:action,p_id:id};
   if(action!=='history')body.p_revision=revision;
   if(action==='close')body.p_reason=reason.trim();
   if(action==='rectify')Object.assign(body,{p_request:request,p_trigger_on:triggerOn,p_due_on:dueOn,p_reason:reason.trim()});
   const result=await api('/rest/v1/rpc/lt50_manual_deadline',{method:'POST',body});
   if(!Number.isSafeInteger(result?.revision)||(action==='history'&&!Array.isArray(result.entries)))throw Error('No se pudo confirmar la versión del término');
   return result;
  },
  async reviewDeadline(id){
   if(!uuidPattern.test(id))throw Error('Término inválido');
   return api(`/rest/v1/lt6_deadlines?id=eq.${encode(id)}&select=id,reviewed_by,reviewed_at`,{method:'PATCH',headers:{Prefer:'return=representation'},body:{reviewed_by:session.user.id,reviewed_at:new Date().toISOString()}});
  },
  async getImportedRegistry(caseId){if(!uuidPattern.test(caseId))throw Error('Expediente inválido');const rows=await api('/rest/v1/lt11_case_registry?select=retrieval_status,retrieval_note&case_id=eq.'+encode(caseId));return rows[0]||null;},
  async searchDocumentContents({query,caseId=null,phrase=false,page=0}={}){
   if(typeof query!=='string'||query.trim().length<2||query.trim().length>180||caseId!==null&&!uuidPattern.test(caseId)||typeof phrase!=='boolean'||!Number.isInteger(page)||page<0||page>49)throw Error('Revisa el texto y los filtros de búsqueda');
   const rows=await api('/rest/v1/rpc/lt31_search_documents',{method:'POST',body:{p_query:query.trim(),p_case:caseId,p_phrase:phrase,p_page:page}});
   if(!Array.isArray(rows)||rows.length>21)throw Error('Resultados de búsqueda no disponibles');
   return rows;
  },
  async downloadDocumentSearchResult({id,case_id,kind}){
   if(!uuidPattern.test(id)||!uuidPattern.test(case_id)||!['version','importado'].includes(kind))throw Error('Resultado documental inválido');
   const judgmentFields='id,case_id,bucket_id,object_path,sha256,size_bytes,storage_status';
   const filter='&id=eq.'+encode(id)+'&case_id=eq.'+encode(case_id);
   if(kind==='importado'){
    const [original]=await api('/rest/v1/lt11_judgments?select='+judgmentFields+filter);
    if(original)return this.downloadImportedJudgment(original);
   }else{
    const [version]=await api('/rest/v1/lt16_document_versions?select=file:lt6_documents(*),judgment:lt11_judgments('+judgmentFields+')'+filter);
    if(version?.file)return this.downloadDocument(version.file);
    if(version?.judgment)return this.downloadImportedJudgment(version.judgment);
   }
   throw Error('El original ya no está disponible para tu cuenta');
  },
  async listDocumentVersions(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');let rows=[];
   for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt16_document_versions?select=*,file:lt6_documents(*),judgment:lt11_judgments(id,case_id,title,bucket_id,object_path,sha256,size_bytes,storage_status,source_docket)&case_id=eq.'+encode(caseId)+'&order=created_at.asc,id.asc&limit=100&offset='+offset);rows.push(...page);if(page.length<100)return rows;}throw Error('Demasiadas versiones');
  },
  async registerDocumentVersion({groupId=null,previousId=null,newGroupId=null,caseId,classification,title,originNote,fileId=null,judgmentId=null}){
   if(![caseId,...[groupId,previousId,newGroupId,fileId,judgmentId].filter(v=>v!==null)].every(v=>uuidPattern.test(v))||Boolean(groupId)!==Boolean(previousId)||Boolean(newGroupId&&(groupId||previousId))||Boolean(fileId)===Boolean(judgmentId)||!['administrativo','trabajo','reservado','secreto_profesional'].includes(classification)||typeof title!=='string'||title.trim().length<3||title.trim().length>250||typeof originNote!=='string'||originNote.trim().length<5||originNote.trim().length>2000)throw Error('Complete archivo, título y procedencia de la versión');
   const rows=await api('/rest/v1/lt16_document_versions',{method:'POST',headers:{Prefer:'return=representation'},body:{case_id:caseId,classification,title:title.trim(),origin_note:originNote.trim(),file_id:fileId,judgment_id:judgmentId,...(groupId?{group_id:groupId,previous_id:previousId}:newGroupId?{group_id:newGroupId}:{})}});if(!rows[0])throw Error('No se pudo registrar la versión');return rows[0];
  },
  async listDocumentRequests(caseId){if(!uuidPattern.test(caseId))throw Error('Expediente inválido');let all=[];for(let offset=0;offset<10000;offset+=100){const rows=await api('/rest/v1/lt16_document_requests?case_id=eq.'+encode(caseId)+'&order=created_at.asc,id.asc&limit=100&offset='+offset);all.push(...rows);if(rows.length<100)return all;}throw Error('Demasiados faltantes');},
  async saveDocumentRequest({requestId=null,previousId=null,caseId,classification,title,state='pendiente',versionId=null,note}){
   if(![caseId,...[requestId,previousId,versionId].filter(v=>v!==null)].every(v=>uuidPattern.test(v))||Boolean(requestId)!==Boolean(previousId)||!['pendiente','recibido','no_disponible'].includes(state)||(state==='recibido')!==Boolean(versionId)||!['administrativo','trabajo','reservado','secreto_profesional'].includes(classification)||typeof title!=='string'||title.trim().length<3||title.trim().length>250||typeof note!=='string'||note.trim().length<5||note.trim().length>2000)throw Error('Complete el faltante y su constancia; la recepción requiere una versión');
   const rows=await api('/rest/v1/lt16_document_requests',{method:'POST',headers:{Prefer:'return=representation'},body:{case_id:caseId,classification,title:title.trim(),state,version_id:versionId,note:note.trim(),...(requestId?{request_id:requestId,previous_id:previousId}:{})}});if(!rows[0])throw Error('No se pudo registrar el faltante');return rows[0];
  },
  async listDocumentTexts(versionId){if(!uuidPattern.test(versionId))throw Error('Versión inválida');let all=[];for(let offset=0;offset<10000;offset+=100){const rows=await api('/rest/v1/lt16_text_runs?version_id=eq.'+encode(versionId)+'&order=created_at.desc,id.desc&limit=100&offset='+offset);all.push(...rows);if(rows.length<100)return all;}throw Error('Demasiados lotes de texto');},
  async listDocumentTextRanges(versionId,sha256){
   if(!uuidPattern.test(versionId)||!/^[a-f0-9]{64}$/.test(sha256))throw Error('Versión o huella inválida');
   const query=new URLSearchParams({select:'first_page,last_page,total_pages',version_id:'eq.'+versionId,sha256:'eq.'+sha256,order:'id.asc',limit:'100'});
   const all=[];
   for(let offset=0;offset<10000;offset+=100){
    query.set('offset',String(offset));
    const rows=await api('/rest/v1/lt16_text_runs?'+query);
    all.push(...rows);
    if(rows.length<100)return all;
   }
   throw Error('Demasiados lotes para comprobar la cobertura');
  },
  async saveDocumentText({versionId,sha256,method,firstPage,lastPage,totalPages,text}){
   if(!uuidPattern.test(versionId)||!/^[a-f0-9]{64}$/.test(sha256)||!['texto_pdf','ocr_local','mixto','texto_plano'].includes(method)||![firstPage,lastPage,totalPages].every(Number.isInteger)||firstPage<1||lastPage<firstPage||lastPage>totalPages||lastPage-firstPage>=10||typeof text!=='string'||text.length<1||text.length>500000)throw Error('Texto o intervalo de páginas inválido (máximo diez páginas por lote)');
   const rows=await api('/rest/v1/lt16_text_runs',{method:'POST',headers:{Prefer:'return=representation'},body:{version_id:versionId,sha256,method,first_page:firstPage,last_page:lastPage,total_pages:totalPages,content_text:text}});if(!rows[0])throw Error('No se pudo guardar el texto');return rows[0];
  },
  async retryDocumentUpload({document,file}){
   if(!document||!uuidPattern.test(document.id))throw Error('Registro inválido');const rows=await api('/rest/v1/lt6_documents?id=eq.'+encode(document.id));const d=rows[0];if(!d)throw Error('Registro no accesible');
   if(!file||file.size!==Number(d.size_bytes)||file.type!==d.mime_type)throw Error('El archivo no coincide con el registro de carga');const bytes=await file.arrayBuffer();const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');if(hash!==d.sha256)throw Error('El archivo no coincide con la huella registrada');
   try{await this.downloadDocument(d);return{id:d.id,metadata:d,verified:true};}catch(e){if(e.storageMissing!==true)throw e;}
   await refreshIfNeeded();const token=requireSession(session);const res=await fetchFn(config.url+'/storage/v1/object/777-legaltech-v06/'+d.object_path,{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token,'Content-Type':d.mime_type,'x-upsert':'false'},body:bytes});if(!res.ok)throw Error('No se completó la carga: HTTP '+res.status);await this.downloadDocument(d);return{id:d.id,metadata:d,verified:true};
  },
  async uploadDocument({firmId,caseId,title,classification,file}){
   if(!uuidPattern.test(firmId)||!uuidPattern.test(caseId))throw Error('Identificadores inválidos');
   if(!['administrativo','trabajo','reservado','secreto_profesional'].includes(classification))throw Error('Clasificación inválida');
   if(!file||!file.size)throw Error('Selecciona un archivo que no esté vacío.');
   if(file.size>5242880)throw Error('El archivo supera el límite de 5 MiB.');
   const accepted={'.pdf':'application/pdf','.txt':'text/plain','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
   const ext=Object.keys(accepted).find(e=>file.name.toLowerCase().endsWith(e));
   if(!ext || file.type!==accepted[ext])throw Error('Formato no admitido. Usa PDF, DOCX, XLSX, PPTX o TXT.');
   const documentId=crypto.randomUUID();
   const name=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-120);
   const objectPath=`${firmId}/${caseId}/${documentId}/${name}`;
   const bytes=await file.arrayBuffer();
   const hex=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
   const metadata={id:documentId,firm_id:firmId,case_id:caseId,title,classification,object_path:objectPath,mime_type:file.type,size_bytes:file.size,sha256:hex};
   await api('/rest/v1/lt6_documents',{method:'POST',body:{...metadata,created_by:session.user.id}});
   try{
   await refreshIfNeeded();
   const token=requireSession(session);
   const r=await fetchFn(`${config.url}/storage/v1/object/777-legaltech-v06/${objectPath}`,{method:'POST',headers:{apikey:config.publishableKey,Authorization:`Bearer ${token}`,'Content-Type':file.type,'x-upsert':'false'},body:bytes});
   if(!r.ok){const e=Error('La carga quedó incompleta. Puede reintentar con el mismo registro y archivo. HTTP '+r.status);e.document=metadata;throw e;}
   await this.downloadDocument(metadata);
   return {id:documentId,objectPath,sha256:hex,metadata,verified:true};
   }catch(e){
    const issue=e instanceof TypeError?Error('No se pudo confirmar la carga. Reintenta el guardado con el mismo archivo.',{cause:e}):e;
    issue.document=metadata;throw issue;
   }
  },
  // La descarga requiere el registro completo visible por RLS; no acepta una ruta suelta.
  // El digest SHA-256 se coteja ANTES de entregar el archivo al navegador.
  async downloadDocument(document){
   if(!document || typeof document!=='object')throw Error('Se requieren metadatos íntegros del documento');
   const {id,firm_id:firmId,case_id:caseId,object_path:objectPath,sha256,size_bytes:size,mime_type:mime}=document;
   if(![id,firmId,caseId].every(v=>uuidPattern.test(v)) ||
      typeof objectPath!=='string'||objectPath.includes('..')||
      !/^[-0-9a-f]{36}\/[-0-9a-f]{36}\/[-0-9a-f]{36}\/[a-zA-Z0-9._-]+$/.test(objectPath)||
      !objectPath.startsWith(`${firmId}/${caseId}/${id}/`)||
      !/^[a-f0-9]{64}$/.test(String(sha256)) ||
      !Number.isSafeInteger(Number(size)) || Number(size)<1 || Number(size)>5242880)
      throw Error('Metadatos de documento inválidos');
   await refreshIfNeeded();
   const token=requireSession(session);
   const r=await fetchFn(`${config.url}/storage/v1/object/authenticated/777-legaltech-v06/${objectPath}`,{
    headers:{apikey:config.publishableKey,Authorization:`Bearer ${token}`}
   });
   if(!r.ok){
    const issue=Error('Acceso al documento denegado: HTTP '+r.status);
    issue.storageMissing=r.status===404;
    if(r.status===400){
     // The official authenticated endpoint wraps an absent object in HTTP 400.
     // Do not retry malformed requests or authorization failures.
     try{
      const data=await r.json();
      issue.storageMissing=String(data?.statusCode)==='404'&&data?.error==='not_found'&&data?.code==='NoSuchKey';
     }catch{}
    }
    throw issue;
   }
   const bytes=await r.arrayBuffer();
   if(bytes.byteLength!==Number(size) || bytes.byteLength>5242880)throw Error('Integridad fallida: tamaño distinto del registro');
   const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
   if(digest!==sha256)throw Error('Integridad fallida: SHA-256 no coincide. Descarga BLOQUEADA');
   return {blob:new Blob([bytes],{type:mime||'application/octet-stream'}),sha256:digest,verified:true};
  },
  async listEvents(caseId) {
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   return api(`/rest/v1/lt7_events?select=id,case_id,event_on,kind,summary,classification,created_at,evidence:lt6_documents(id,firm_id,case_id,title,classification,object_path,sha256,size_bytes,mime_type)&case_id=eq.${encode(caseId)}&order=event_on.desc&limit=100`);
  },
  async addEvent({firmId,caseId,eventOn,kind,summary,classification='trabajo',evidenceId=null}) {
   if(!uuidPattern.test(firmId)||!uuidPattern.test(caseId)||!validDate(eventOn)||!['notificacion','audiencia','providencia','radicacion','prueba','otra'].includes(kind))throw Error('Actuación inválida');
   if(typeof summary!=='string'||summary.trim().length<5||summary.trim().length>500||!['administrativo','trabajo','reservado','secreto_profesional'].includes(classification))throw Error('Resumen o reserva inválida');
   if(evidenceId!==null&&!uuidPattern.test(evidenceId))throw Error('Soporte inválido');
   return api('/rest/v1/lt7_events?select=id,event_on,summary',{method:'POST',headers:{Prefer:'return=representation'},body:{firm_id:firmId,case_id:caseId,event_on:eventOn,kind,summary:summary.trim(),classification,evidence_id:evidenceId,created_by:session.user.id}});
  },
  async listMembers(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   return api(`/rest/v1/lt6_members?select=case_id,user_id,reserved_access,created_at&case_id=eq.${encode(caseId)}`);
  },
  async addMember({firmId,caseId,userId,reservedAccess=false}){
   if(![firmId,caseId,userId].every(v=>uuidPattern.test(v)))throw Error('Identificador inválido');
   return api('/rest/v1/lt6_members?select=case_id,user_id',{method:'POST',headers:{Prefer:'return=representation'},body:{firm_id:firmId,case_id:caseId,user_id:userId,reserved_access:Boolean(reservedAccess),assigned_by:session.user.id}});
  },
  async removeMember({caseId,userId}){
   if(!uuidPattern.test(caseId)||!uuidPattern.test(userId))throw Error('Identificador inválido');
   return api(`/rest/v1/lt6_members?case_id=eq.${encode(caseId)}&user_id=eq.${encode(userId)}`,{method:'DELETE'});
  },
  async closeDeadline({id,note}) {
   if(!uuidPattern.test(id)||typeof note!=='string'||note.trim().length<5)throw Error('Constancia inválida');
   return api(`/rest/v1/lt6_deadlines?id=eq.${encode(id)}&select=id,completed_at`,{method:'PATCH',headers:{Prefer:'return=representation'},body:{completed_at:new Date().toISOString(),completed_by:session.user.id,completion_note:note.trim()}});
  },

  async listLegalSources({q='',authority='',status='',page=0}={}){
   if(typeof q!=='string'||q.length>180||!Number.isInteger(page)||page<0)throw Error('Búsqueda inválida');
   if(authority&&!authorityNames[authority]||status&&!['pendiente','revisada','observada'].includes(status))throw Error('Filtro inválido');
   const params=new URLSearchParams({select:legalSelect,order:'updated_at.desc,id.asc',limit:'51',offset:String(page*50)});
   if(q.trim())params.set('search_vector','wfts(spanish).'+q.trim());
   if(authority)params.set('authority','eq.'+authority);
   if(status)params.set('status','eq.'+status);
   return api('/rest/v1/lt10_sources?'+params);
  },
  async getLegalSource(id){
   if(!uuidPattern.test(id))throw Error('Ficha inválida');
   const rows=await api('/rest/v1/lt10_sources?select='+legalSelect+'&id=eq.'+encode(id));
   if(!rows[0])throw Error('Ficha no disponible para este usuario');return rows[0];
  },
  async saveLegalSource({id=null,revision=null,firmId,fields}){
   const body=normalizeLegalSource(fields);
   if(!uuidPattern.test(firmId))throw Error('Firma inválida');
   if(id&&(!uuidPattern.test(id)||!Number.isInteger(revision)||revision<1))throw Error('Ficha o revisión inválida');
   const query=id?'&id=eq.'+encode(id)+'&revision=eq.'+revision:'';
   const rows=await api('/rest/v1/lt10_sources?select='+legalSelect+query,{method:id?'PATCH':'POST',headers:{Prefer:'return=representation'},body:id?body:{...body,firm_id:firmId,created_by:session.user.id}});
   if(!rows[0])throw Error('La ficha cambió. Vuelva a abrirla antes de guardar');return rows[0];
  },
  async reviewLegalSource({id,revision,status,note}){
   if(!uuidPattern.test(id)||!Number.isInteger(revision)||revision<1||!['revisada','observada'].includes(status)||typeof note!=='string'||note.trim().length<12)throw Error('Constancia de revisión incompleta');
   const rows=await api('/rest/v1/rpc/lt10_review_source',{method:'POST',body:{p_id:id,p_revision:revision,p_status:status,p_note:note.trim()}});
   if(!rows[0])throw Error('La ficha cambió. Actualice antes de revisar');return rows[0];
  },
  async linkLegalCitation({caseId,sourceId,revision}){
   if(!uuidPattern.test(caseId)||!uuidPattern.test(sourceId)||!Number.isInteger(revision)||revision<1)throw Error('Cita inválida');
   return api('/rest/v1/rpc/lt10_link_source',{method:'POST',body:{p_case:caseId,p_source:sourceId,p_revision:revision}});
  },
  async listCaseCitations(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   const params=new URLSearchParams({select:'id,case_id,source_id,source_revision,citation_snapshot,created_at,source:lt10_sources(id,status,revision)',case_id:'eq.'+caseId,order:'created_at.desc',limit:'100'});
   return api('/rest/v1/lt10_case_citations?'+params);
  },
  async listHearings({from,to,caseId=null,mine=false,page=0}={}){
   if(!isIsoDay(from)||!isIsoDay(to)||from>to||caseId!==null&&!uuidPattern.test(caseId)||typeof mine!=='boolean'||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtro de audiencias inválido');
   return api('/rest/v1/rpc/lt46_list_hearing_agenda',{method:'POST',body:{p_from:from,p_to:to,p_case:caseId,p_mine:mine,p_page:page}});
  },
  async listRecentHearingVersions(caseId){
   if(!uuidPattern.test(caseId))throw Error('Seleccione un expediente');
   return api('/rest/v1/lt46_hearing_versions?case_id=eq.'+encode(caseId)+'&order=created_at.desc,revision.desc,id.asc&limit=101');
  },
  async listHearingHistory(hearingId){
   if(!uuidPattern.test(hearingId))throw Error('Audiencia inválida');
   const all=[];
   for(let offset=0;offset<10000;offset+=100){
    const rows=await api('/rest/v1/lt46_hearing_versions?hearing_id=eq.'+encode(hearingId)+'&order=revision.asc&limit=100&offset='+offset);
    all.push(...rows);if(rows.length<100)return all;
   }
   throw Error('El historial tiene demasiadas revisiones para esta vista');
  },
  async saveHearing({hearingId=null,previousId=null,caseId,responsibleId,citationId,title,startsAt,modality,note,status='programada'}={}){
   const ids=[caseId,responsibleId,citationId,...[hearingId,previousId].filter(x=>x!==null)];
   if(!ids.every(x=>uuidPattern.test(x))||Boolean(hearingId)!==Boolean(previousId)||status==='cancelada'&&!previousId||
      typeof title!=='string'||title.trim().length<3||title.trim().length>200||
      typeof note!=='string'||note.trim().length<5||note.trim().length>1000||
      !['virtual','presencial','mixta'].includes(modality)||!['programada','cancelada'].includes(status)||
      typeof startsAt!=='string'||!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/.test(startsAt)||
      !isIsoDay(startsAt.slice(0,10))||!Number.isFinite(Date.parse(startsAt))||new Date(startsAt).toISOString()!==startsAt)
    throw Error('Complete la audiencia y su constancia con datos válidos');
   const body={case_id:caseId,responsible_id:responsibleId,citation_id:citationId,title:title.trim(),starts_at:startsAt,
    modality,status,change_note:note.trim(),...(hearingId?{hearing_id:hearingId,previous_id:previousId}:{})};
   const rows=await api('/rest/v1/lt46_hearing_versions',{method:'POST',headers:{Prefer:'return=representation'},body});
   if(!rows[0])throw Error('No se pudo guardar la audiencia');
   return rows[0];
  },
  async getAgendaSummary({from,to,caseId=null,mine=true,kind=null}={}){
   if(!isIsoDay(from)||!isIsoDay(to)||from>to||caseId!==null&&!uuidPattern.test(caseId)||typeof mine!=='boolean'||kind!==null&&!['tarea','termino'].includes(kind))throw Error('Consulta de agenda inválida');
   return api('/rest/v1/rpc/lt15_agenda_summary',{method:'POST',body:{p_from:from,p_to:to,p_case:caseId,p_mine:mine,p_kind:kind}});
  },
  async listAgenda({from,to,caseId=null,mine=true,kind=null,scope='range',page=0}={}){
   if(!isIsoDay(from)||!isIsoDay(to)||from>to||caseId!==null&&!uuidPattern.test(caseId)||typeof mine!=='boolean'||kind!==null&&!['tarea','termino'].includes(kind)||!['range','alerts','overdue','today','soon','unreviewed','undated'].includes(scope)||!Number.isInteger(page)||page<0||page>10000)throw Error('Consulta de agenda inválida');
   return api('/rest/v1/rpc/lt15_agenda_list',{method:'POST',body:{p_from:from,p_to:to,p_case:caseId,p_mine:mine,p_kind:kind,p_scope:scope,p_page:page}});
  },
  async listTasks({caseId=null,assigneeId=null,status=null,q='',page=0}={}){
   if(caseId!==null&&!uuidPattern.test(caseId)||assigneeId!==null&&!uuidPattern.test(assigneeId)||status!==null&&!['pendiente','en_curso','completada','cancelada'].includes(status)||typeof q!=='string'||q.length>180||!Number.isInteger(page)||page<0||page>10000)throw Error('Filtro de tareas inválido');
   return api('/rest/v1/rpc/lt14_list_tasks',{method:'POST',body:{p_case:caseId,p_assignee:assigneeId,p_status:status,p_query:q,p_page:page}});
  },
  async listTaskHistory(taskId){
   if(!uuidPattern.test(taskId))throw Error('Tarea inválida');
   let rows=[];for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt14_task_versions?task_id=eq.'+encode(taskId)+'&order=revision.asc&limit=100&offset='+offset);rows.push(...page);if(page.length<100)return rows;}throw Error('Demasiadas versiones para mostrar');
  },
  async saveTask({taskId=null,previousId=null,caseId,assigneeId,title,description='',priority='normal',dueOn=null,status='pendiente',classification='trabajo',judgmentId=null,sheetId=null,note}={}){
   const ids=[caseId,assigneeId,...[taskId,previousId,judgmentId,sheetId].filter(x=>x!==null)];const d=dueOn===null?null:new Date(String(dueOn)+'T00:00:00Z');
   if(!ids.every(v=>uuidPattern.test(v))||Boolean(taskId)!==Boolean(previousId)||typeof title!=='string'||title.trim().length<3||title.trim().length>250||typeof description!=='string'||description.length>4000||!['baja','normal','alta','urgente'].includes(priority)||!['pendiente','en_curso','completada','cancelada'].includes(status)||!['administrativo','trabajo','reservado'].includes(classification)||typeof note!=='string'||note.trim().length<5||note.trim().length>2000||dueOn!==null&&(!validDate(dueOn)||Number.isNaN(d.valueOf())||d.toISOString().slice(0,10)!==dueOn)||sheetId&&!judgmentId||judgmentId&&classification!=='reservado')throw Error('Complete la tarea y su constancia con datos válidos');
   const body={case_id:caseId,assignee_id:assigneeId,title:title.trim(),description,priority,due_on:dueOn,status,classification,judgment_id:judgmentId,sheet_id:sheetId,change_note:note.trim(),...(taskId?{task_id:taskId,previous_id:previousId}:{})};
   const rows=await api('/rest/v1/lt14_task_versions',{method:'POST',headers:{Prefer:'return=representation'},body});if(!rows[0])throw Error('No se pudo guardar la tarea');return rows[0];
  },
  async listDecisionSheets(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   let rows=[];for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt13_decision_sheets?select=id,judgment_id,review_id,previous_id,expected_sha256,court,decision_date,instance,outcome,ruling,locator,note,reviewed_by,created_at&case_id=eq.'+encode(caseId)+'&order=created_at.asc,id.asc&limit=100&offset='+offset);rows.push(...page);if(page.length<100)return rows;}throw Error('Demasiadas fichas para mostrar');
  },
  async addDecisionSheet({documentId,sha256,reviewId,previousId=null,court,decisionDate,instance,outcome,ruling,locator,note}={}){
   const textOk=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max;
   const date=new Date(String(decisionDate)+'T00:00:00Z');
   if(!uuidPattern.test(documentId)||!uuidPattern.test(reviewId)||!/^[a-f0-9]{64}$/.test(sha256)||previousId!==null&&!uuidPattern.test(previousId)||!validDate(decisionDate)||Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==decisionDate||!['primera','segunda','unica','otra'].includes(instance)||!textOk(court,2,300)||!textOk(outcome,3,1000)||!textOk(ruling,20,12000)||!textOk(locator,2,250)||!textOk(note,10,4000))throw Error('Complete la ficha: fecha válida, despacho, decisión, parte resolutiva y cotejo');
   const rows=await api('/rest/v1/lt13_decision_sheets',{method:'POST',headers:{Prefer:'return=representation'},body:{judgment_id:documentId,expected_sha256:sha256,review_id:reviewId,previous_id:previousId,court:court.trim(),decision_date:decisionDate,instance,outcome:outcome.trim(),ruling:ruling.trim(),locator:locator.trim(),note:note.trim()}});
   if(!rows[0])throw Error('No se pudo registrar la ficha');return rows[0];
  },
  async listJudgmentReviews(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   let rows=[];for(let offset=0;offset<10000;offset+=100){const page=await api('/rest/v1/lt12_judgment_reviews?select=id,judgment_id,previous_id,expected_sha256,state,locator,note,reviewed_by,created_at&case_id=eq.'+encode(caseId)+'&order=created_at.asc,id.asc&limit=100&offset='+offset);rows.push(...page);if(page.length<100)return rows;}throw Error('Demasiadas revisiones para mostrar');
  },
  async addJudgmentReview({documentId,sha256,previousId=null,state,locator,note}={}){
   if(!uuidPattern.test(documentId)||!/^[a-f0-9]{64}$/.test(sha256)||previousId!==null&&!uuidPattern.test(previousId)||!['cotejada','observada'].includes(state)||typeof locator!=='string'||locator.trim().length<2||locator.trim().length>250||typeof note!=='string'||note.trim().length<10||note.trim().length>4000)throw Error('Complete el cotejo: sentencia, páginas y observaciones válidas');
   const rows=await api('/rest/v1/lt12_judgment_reviews',{method:'POST',headers:{Prefer:'return=representation'},body:{judgment_id:documentId,expected_sha256:sha256,previous_id:previousId,state,locator:locator.trim(),note:note.trim()}});
   if(!rows[0])throw Error('No se pudo registrar el cotejo');return rows[0];
  },
  async getImportSummary(){return api('/rest/v1/rpc/lt11_import_summary',{method:'POST',body:{}});},
  async listImportedCases({q='',status='',page=0}={}){
   if(typeof q!=='string'||q.length>180||!Number.isInteger(page)||page<0)throw Error('Consulta inválida');
   const statuses=['por_buscar','con_sentencia','por_verificar','sin_radicado_completo','acceso_limitado','sin_archivo_publico','sin_sentencia_localizada','reservado_origen','busqueda_parcial'];
   if(status&&!statuses.includes(status))throw Error('Estado inválido');
   const params=new URLSearchParams({select:'case_id,claimant_label,control_label,court,city,docket_raw,dockets,judgment_indicated,retrieval_status,retrieval_note,checked_at',order:'claimant_label.asc,case_id.asc',limit:'51',offset:String(page*50)});
   const canonical=q.trim().replace(/[\s.\-]/g,'');
   if(/^\d{23}$/.test(canonical))params.set('dockets','cs.{'+canonical+'}');else if(q.trim())params.set('search_vector','wfts(spanish).'+q.trim());if(status)params.set('retrieval_status','eq.'+status);
   return api('/rest/v1/lt11_case_registry?'+params);
  },
  async getCaseSourceRows(caseId){
   if(!uuidPattern.test(caseId))throw Error('Expediente inválido');
   return api('/rest/v1/lt11_source_rows?select=sheet_name,row_number,original_cells,batch:lt11_import_batches(source_name,summary)&case_id=eq.'+encode(caseId)+'&order=sheet_name,row_number');
  },
  async searchImportedJudgments({q='',caseId='',page=0}={}){
   if(typeof q!=='string'||q.length>180||caseId&&!uuidPattern.test(caseId)||!Number.isInteger(page)||page<0)throw Error('Consulta de documentos inválida');
   const params=new URLSearchParams({select:'id,case_id,title,document_kind,match_status,review_status,source_url,source_docket,source_court,bucket_id,object_path,sha256,size_bytes,page_count,evidence,storage_status,downloaded_at',order:'source_docket.asc,id.asc',limit:'51',offset:String(page*50)});
   const canonical=q.trim().replace(/[\s.\-]/g,'');
   if(/^\d{23}$/.test(canonical))params.set('source_docket','eq.'+canonical);else if(q.trim())params.set('search_vector','wfts(spanish).'+q.trim());if(caseId)params.set('case_id','eq.'+caseId);
   return api('/rest/v1/lt11_judgments?'+params);
  },
  async getImportedJudgmentText(id){
   if(!uuidPattern.test(id))throw Error('Documento inválido');
   const rows=await api('/rest/v1/lt11_judgments?select=id,content_text,evidence&id=eq.'+encode(id));
   if(!rows[0])throw Error('Documento no disponible');return rows[0];
  },
  async downloadImportedJudgment(document){
   if(!document||![document.id,document.case_id].every(x=>uuidPattern.test(x))||document.bucket_id!=='777-legaltech-sentencias'||document.storage_status!=='disponible'||!/^[a-f0-9]{64}$/.test(document.sha256)||!Number.isSafeInteger(Number(document.size_bytes))||document.size_bytes<1||document.size_bytes>26214400)throw Error('Metadatos de sentencia inválidos');
   if(!new RegExp('^[0-9a-f-]{36}/'+document.case_id+'/'+document.id+'/[a-zA-Z0-9_-]+\\.pdf$').test(document.object_path))throw Error('Ruta de sentencia inválida');
   await refreshIfNeeded();const token=requireSession(session);
   const r=await fetchFn(config.url+'/storage/v1/object/authenticated/'+document.bucket_id+'/'+document.object_path,{headers:{apikey:config.publishableKey,Authorization:'Bearer '+token}});
   if(!r.ok)throw Error('Descarga no disponible: HTTP '+r.status);
   const bytes=await r.arrayBuffer();if(bytes.byteLength!==Number(document.size_bytes)||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Integridad fallida: archivo PDF distinto del registro');
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
   if(hash!==document.sha256)throw Error('Integridad fallida: SHA-256 no coincide');
   return {blob:new Blob([bytes],{type:'application/pdf'}),verified:true,sha256:hash};
  },
 };
}
