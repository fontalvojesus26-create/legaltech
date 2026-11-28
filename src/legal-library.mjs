// v0.3 · Catálogo de consulta jurídica manual. El dominio oficial no acredita contenido ni vigencia.
import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';

const KINDS = ['sentencia','auto','ley','decreto','doctrina','otra'];
const AUTHORITIES = ['corte_constitucional','consejo_estado','corte_suprema','legislacion','procuraduria'];
const TRUSTED_HOSTS = ['corteconstitucional.gov.co','consejodeestado.gov.co','cortesuprema.gov.co','ramajudicial.gov.co','suin-juriscol.gov.co','procuraduria.gov.co','mintic.gov.co','funcionpublica.gov.co'];
const AUTHORITY_HOSTS = {corte_constitucional:['corteconstitucional.gov.co'],consejo_estado:['consejodeestado.gov.co','ramajudicial.gov.co'],corte_suprema:['cortesuprema.gov.co','ramajudicial.gov.co'],legislacion:['suin-juriscol.gov.co','mintic.gov.co','funcionpublica.gov.co'],procuraduria:['procuraduria.gov.co']};
const AUTHORITY_NAMES = {corte_constitucional:'Corte Constitucional',consejo_estado:'Consejo de Estado',corte_suprema:'Corte Suprema de Justicia',legislacion:'Legislación colombiana',procuraduria:'Procuraduría General de la Nación'};
function officialUrl(value, authority, requiredStr, fail){
 const raw=requiredStr(value,'URL de publicación oficial',1200);
 let u;try {u = new URL(raw);}catch{fail(400,'URL inválida');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||!TRUSTED_HOSTS.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))) fail(400,'Se requiere enlace HTTPS a un dominio institucional permitido');
 if(!AUTHORITY_HOSTS[authority]?.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))fail(400,'El dominio no corresponde a la corporación o autoridad seleccionada');
 return u.href;
}
function searchTerms(q,fail){
 if(q.length>120)fail(400,'Búsqueda demasiado larga');
 const terms=(q.normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]).slice(0,12);
 return terms.map(t=>'"'+t+'"').join(' AND ');
}
function reindex(id){
 const s=one('SELECT * FROM legal_sources WHERE id=?',id);
 if(!s)return;
 const ps=one("SELECT group_concat(locator || ' ' || exact_text || ' ' || ifnull(analysis_note,''), ' ') AS full_text FROM legal_passages WHERE source_id=?",id);
 run('DELETE FROM legal_sources_fts WHERE source_id=?',id);
 run('INSERT INTO legal_sources_fts(source_id,title,identifier,docket,authority,topics,summary,passages) VALUES(?,?,?,?,?,?,?,?)',id,s.title,s.identifier,s.docket||'',AUTHORITY_NAMES[s.authority],s.topics,s.summary,ps?.full_text||'');
}
function invalidate(id){
 run("UPDATE legal_sources SET status='pendiente',review_note=NULL,reviewed_by=NULL,reviewed_at=NULL,approved_revision=NULL,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?",id);
}
function citationText(s,p){
 const details=[AUTHORITY_NAMES[s.authority],s.identifier];
 if(s.decision_date)details.push(s.decision_date);
 if(s.docket)details.push('rad. '+s.docket);
 if(s.rapporteur)details.push('M. P./C. P.: '+s.rapporteur);
 details.push(p.locator);
 return details.join(', ')+'. Fuente oficial registrada: '+s.official_url;
}
export const officialPortals=Object.freeze([
 {authority:'Corte Constitucional',url:'https://www.corteconstitucional.gov.co/relatoria/'},
 {authority:'Consejo de Estado · buscador',url:'https://consejodeestado.gov.co/buscador-de-jurisprudencia2/index.htm'},
 {authority:'Corte Suprema · relatorías',url:'https://cortesuprema.gov.co/corte/index.php/jurisprudencia/'},
 {authority:'SUIN-Juriscol',url:'https://www.suin-juriscol.gov.co/'}
]);
export async function handleLegalRoutes(ctx){
 const {req,res,pathname,user,ip,send,readJson,requiredStr,optionalStr,dateOnly,audit,fail}=ctx;
 const reply=(status,data)=>{send(res,status,data);return true;};
 if(!pathname.startsWith('/api/legal/'))return false;
 const onlyLawyer=()=>{if(user.role!=='abogado')fail(403,'Esta operación exige abogado autenticado');};
 const visible=(s)=>user.role!=='secretaria'||s.status==='revisada';
 const sourceOr404=(id)=>{const s=one('SELECT * FROM legal_sources WHERE id=?',id);if(!s||!visible(s))fail(404,'Fuente no disponible');return s;};
 if(req.method==='GET'&&pathname==='/api/legal/portals')return reply(200,{items:officialPortals,automatedSync:false});
 if(req.method==='GET'&&pathname==='/api/legal/sources'){
  const params=new URL(req.url,'http://localhost').searchParams;
  const q=(params.get('q')||'').trim(),authority=params.get('authority')||'',status=params.get('status')||'';
  if(authority&&!AUTHORITIES.includes(authority))fail(400,'Autoridad no reconocida');
  if(status&&!['pendiente','revisada','observada'].includes(status))fail(400,'Estado no reconocido');
  const terms=searchTerms(q,fail);
  let sql=`SELECT s.id,s.kind,s.authority,s.title,s.identifier,s.docket,s.decision_date,s.rapporteur,s.chamber,s.topics,s.summary,s.official_url,s.status,s.reviewed_at,s.revision,s.created_at,
      (SELECT count(*) FROM legal_passages p WHERE p.source_id=s.id) AS passages_count
      FROM legal_sources s`;
  const filters=[],bind=[];
  if(terms){sql+=' JOIN legal_sources_fts ON legal_sources_fts.source_id=s.id';filters.push('legal_sources_fts MATCH ?');bind.push(terms);}
  if(user.role==='secretaria'){filters.push("s.status='revisada'");}
  if(authority){filters.push('s.authority=?');bind.push(authority);}
  if(status){filters.push('s.status=?');bind.push(status);}
  if(filters.length)sql+=' WHERE '+filters.join(' AND ');
  sql+=terms?' ORDER BY bm25(legal_sources_fts),s.created_at DESC LIMIT 100':' ORDER BY s.created_at DESC LIMIT 100';
  const items=all(sql,...bind);
  return reply(200,{items,total_returned:items.length,limited_to:100,automatedVerification:false});
 }
 if(req.method==='POST'&&pathname==='/api/legal/sources'){
  onlyLawyer();const body=await readJson(req);
  const kind=requiredStr(body.kind,'tipo',35),authority=requiredStr(body.authority,'autoridad',50);
  if(!KINDS.includes(kind)||!AUTHORITIES.includes(authority))fail(400,'Tipo o autoridad inválidos');
  const title=requiredStr(body.title,'título',250),identifier=requiredStr(body.identifier,'identificador',110),url=officialUrl(body.official_url,authority,requiredStr,fail);
  const date=body.decision_date?dateOnly(body.decision_date):null;
  if(['sentencia','auto'].includes(kind)&&!date)fail(400,'La providencia debe tener fecha de decisión');
  const docket=optionalStr(body.docket,'radicación',120),rapporteur=optionalStr(body.rapporteur,'ponente',160),chamber=optionalStr(body.chamber,'sala/sección',120);
  const topics=requiredStr(body.topics,'temas',350),summary=requiredStr(body.summary,'reseña técnica',1500);
  const id=randomUUID();transaction(()=>{
   run(`INSERT INTO legal_sources(id,kind,authority,title,identifier,docket,decision_date,rapporteur,chamber,topics,summary,official_url,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,id,kind,authority,title,identifier,docket,date,rapporteur,chamber,topics,summary,url,user.id);
   reindex(id);audit(user.id,'create','legal_source',id,'success',ip);
  });
  return reply(201,{id,status:'pendiente',disclaimer:'No ha sido revisada; el enlace no prueba el contenido'});
 }
 const match=pathname.match(/^\/api\/legal\/sources\/([a-zA-Z0-9-]+)(?:\/(.*))?$/);
 if(match){
  const id=match[1],sub=match[2]||'',s=sourceOr404(id);
  if(req.method==='GET'&&!sub){
   const passages=all('SELECT id,locator,exact_text,analysis_note,created_at FROM legal_passages WHERE source_id=? ORDER BY created_at,id',id);
   return reply(200,{source:s,passages,copyable:s.status==='revisada'&&s.approved_revision===s.revision});
  }
  if(req.method==='PATCH'&&!sub){
   onlyLawyer();const body=await readJson(req);
   const title=requiredStr(body.title??s.title,'título',250),identifier=requiredStr(body.identifier??s.identifier,'identificador',110);
   const kind=requiredStr(body.kind??s.kind,'tipo',35),authority=requiredStr(body.authority??s.authority,'autoridad',50);
   if(!KINDS.includes(kind)||!AUTHORITIES.includes(authority))fail(400,'Tipo o autoridad inválidos');
   const official=officialUrl(body.official_url??s.official_url,authority,requiredStr,fail);
   const date=body.decision_date===null?null:body.decision_date?dateOnly(body.decision_date):s.decision_date;
   if(['sentencia','auto'].includes(kind)&&!date)fail(400,'La providencia requiere fecha');
   const docket=optionalStr(body.docket??s.docket,'radicación',120),rapporteur=optionalStr(body.rapporteur??s.rapporteur,'ponente',160),chamber=optionalStr(body.chamber??s.chamber,'sala',120);
   const topics=requiredStr(body.topics??s.topics,'temas',350),summary=requiredStr(body.summary??s.summary,'reseña técnica',1500);
   transaction(()=>{
    run(`UPDATE legal_sources SET kind=?,authority=?,title=?,identifier=?,docket=?,decision_date=?,rapporteur=?,chamber=?,topics=?,summary=?,official_url=? WHERE id=?`,kind,authority,title,identifier,docket,date,rapporteur,chamber,topics,summary,official,id);
    invalidate(id);reindex(id);audit(user.id,'edit_invalidate_review','legal_source',id,'success',ip);
   });return reply(200,{id,status:'pendiente',revalidationRequired:true});
  }
  if(req.method==='POST'&&sub==='passages'){
   onlyLawyer();const body=await readJson(req),locator=requiredStr(body.locator,'página o párrafo',160),exactText=requiredStr(body.exact_text,'fragmento documental',2500);
   const note=optionalStr(body.analysis_note,'observación analítica',1200),pid=randomUUID();
   transaction(()=>{
    run('INSERT INTO legal_passages(id,source_id,locator,exact_text,analysis_note,created_by) VALUES(?,?,?,?,?,?)',pid,id,locator,exactText,note,user.id);
    invalidate(id);reindex(id);audit(user.id,'add_passage_invalidate_review','legal_source',id,'success',ip);
   });return reply(201,{id:pid,source_id:id,status:'pendiente',revalidationRequired:true});
  }
  const passageMatch=sub.match(/^passages\/([a-zA-Z0-9-]+)$/);
  if(req.method==='DELETE'&&passageMatch){
   onlyLawyer();const p=one('SELECT id FROM legal_passages WHERE id=? AND source_id=?',passageMatch[1],id);
   if(!p)fail(404,'Fragmento no encontrado');
   if(one('SELECT id FROM case_legal_references WHERE passage_id=?',p.id))fail(409,'Fragmento ya vinculado a expediente: debe conservarse su trazabilidad');
   transaction(()=>{run('DELETE FROM legal_passages WHERE id=?',p.id);invalidate(id);reindex(id);audit(user.id,'remove_passage_invalidate_review','legal_source',id,'success',ip);});
   return reply(200,{ok:true,revalidationRequired:true});
  }
  if(req.method==='POST'&&sub==='review'){
   onlyLawyer();const body=await readJson(req),decision=requiredStr(body.decision,'decisión',20),note=requiredStr(body.review_note,'constancia de revisión',1500);
   if(!['revisada','observada'].includes(decision)||note.length<30)fail(400,'La revisión exige decisión válida y sustento de mínimo 30 caracteres');
   if(decision==='revisada'&&!one('SELECT id FROM legal_passages WHERE source_id=? LIMIT 1',id))fail(409,'Incorpore un fragmento con localizador antes de marcar revisada');
   // No hay descarga, comparación ni constatación remota automática. Queda registrada responsabilidad humana.
   transaction(()=>{
    run('UPDATE legal_sources SET status=?,review_note=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,approved_revision=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',decision,note,user.id,decision==='revisada'?s.revision:null,id);
    audit(user.id,'manual_review_'+decision,'legal_source',id,'success',ip);
   });return reply(200,{id,status:decision,manualOnly:true,externalVerificationPerformed:false});
  }
  const citeMatch=sub.match(/^passages\/([a-zA-Z0-9-]+)\/citation$/);
  if(req.method==='GET'&&citeMatch){
   const p=one('SELECT * FROM legal_passages WHERE id=? AND source_id=?',citeMatch[1],id);if(!p)fail(404,'Fragmento inexistente');
   if(s.status!=='revisada'||s.approved_revision!==s.revision)fail(409,'No emitir referencia lista para copiar sin revisión humana vigente');
   audit(user.id,'copy_citation','legal_source',id,'success',ip);
   return reply(200,{citation:citationText(s,p),exact_text:p.exact_text,locator:p.locator,reviewed_at:s.reviewed_at,notice:'Revisión humana interna; corrobore fuente, contexto y vigencia antes de radicar'});
  }
 }
 fail(404,'Ruta jurídica no encontrada');
}
export function handleCaseLegalReferences(ctx){
 const {req,res,caseId,sub,user,ip,send,readJson,requiredStr,audit,fail}=ctx;
 const reply=(status,data)=>{send(res,status,data);return true;};
 if(sub!=='legal-references')return false;
 if(user.role==='secretaria')fail(403,'Investigación jurídica restringida a abogados y auxiliares asignados');
 if(req.method==='GET'){
  const items=all(`SELECT r.id,r.relevance_note,r.created_at,s.id AS source_id,s.identifier,s.authority,s.official_url,s.status,s.revision,s.approved_revision,p.id AS passage_id,p.locator,p.exact_text
   FROM case_legal_references r JOIN legal_passages p ON p.id=r.passage_id JOIN legal_sources s ON s.id=p.source_id
   WHERE r.case_id=? ORDER BY r.created_at DESC`,caseId);
  return reply(200,{items,disclaimer:'Vinculación interna; las referencias requieren comprobación de vigencia y contexto'});
 }
 if(req.method==='POST'){
  if(user.role!=='abogado')fail(403,'Solo abogado asignado puede incorporar referencias jurídicas');
  return (async()=>{
   const body=await readJson(req),passageId=requiredStr(body.passage_id,'fragmento',70),note=requiredStr(body.relevance_note,'pertinencia',1000);
   if(note.length<15)fail(400,'Explique la pertinencia en al menos 15 caracteres');
   const p=one(`SELECT p.id,s.status,s.revision,s.approved_revision FROM legal_passages p JOIN legal_sources s ON s.id=p.source_id WHERE p.id=?`,passageId);
   if(!p||p.status!=='revisada'||p.approved_revision!==p.revision)fail(409,'La referencia requiere fuente jurídicamente revisada');
   if(one('SELECT id FROM case_legal_references WHERE case_id=? AND passage_id=?',caseId,passageId))fail(409,'Referencia ya vinculada');
   const id=randomUUID();transaction(()=>{run('INSERT INTO case_legal_references(id,case_id,passage_id,relevance_note,created_by) VALUES(?,?,?,?,?)',id,caseId,passageId,note,user.id);audit(user.id,'attach_reference','case_legal_reference',id,'success',ip,caseId);});
   return reply(201,{id,case_id:caseId,passage_id:passageId});
  })();
 }
 fail(404,'Ruta no encontrada');
}
