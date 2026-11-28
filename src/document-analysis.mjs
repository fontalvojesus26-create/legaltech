// 777 LEGALTECH v0.4 · Análisis probatorio asistido por registros humanos.
// Sin servicios externos, OCR, inferencia de hechos ni generación de jurisprudencia.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {all,one,run,transaction,DATA_DIR} from './db.mjs';
import {canReadDocument} from './permissions.mjs';
import {extractText,exactTextInSource} from './text-extract.mjs';
const STANCES=['respalda','contradice','contexto'];
const TEMPLATES=['descargos','peticion','alegatos','general'];
const LEVEL=['administrativo','trabajo','reservado','secreto_profesional'];
const sha=s=>createHash('sha256').update(s).digest('hex');
const replyFactory=(send,res)=>(status,body)=>{send(res,status,body);return true;};
const isLawyer=user=>user.role==='abogado';
function visibleFact(f,user,membership){return canReadDocument(user.role,f.classification,!!membership.reserved_access);}
function allowedDraft(d,user,membership){return canReadDocument(user.role,d.classification,!!membership.reserved_access);}
function lawyerOrFail(user,fail){if(!isLawyer(user))fail(403,'Esta operación requiere abogado asignado');}
function documentFor(caseId,id,user,membership,fail){
 const d=one('SELECT * FROM documents WHERE case_id=? AND id=?',caseId,id);
 if(!d||!canReadDocument(user.role,d.classification,!!membership.reserved_access))fail(404,'Documento no disponible');
 return d;
}
function flags(rows){
 const issues=new Map();
 for(const f of rows.filter(x=>x.reviewed_at)){
  const key=f.issue_key.toLocaleLowerCase('es').trim();
  if(!issues.has(key))issues.set(key,{issue_key:f.issue_key,respalda:[],contradice:[]});
  if(f.stance==='respalda'||f.stance==='contradice')issues.get(key)[f.stance].push(f.id);
 }
 return [...issues.values()].filter(v=>v.respalda.length&&v.contradice.length).map(x=>({...x,label:'Contraste señalado por el equipo; no es contradicción acreditada automáticamente'}));
}
function freshDraft(d){
 const refs=all('SELECT * FROM draft_evidence_snapshots WHERE draft_id=?',d.id);
 if(refs.length===0)return false;
 return refs.every(ref=>{
  if(ref.evidence_kind==='fact'){
   const f=one('SELECT reviewed_at,document_id,case_id FROM analysis_facts WHERE id=?',ref.evidence_id);
   return Boolean(f?.reviewed_at)&&f.case_id===d.case_id;
  }
  const p=one(`SELECT s.revision,s.approved_revision,s.status FROM legal_passages p JOIN legal_sources s ON s.id=p.source_id WHERE p.id=?`,ref.evidence_id);
  return Boolean(p)&&p.revision===ref.source_revision&&p.approved_revision===p.revision&&p.status==='revisada';
 });
}
function draftText({caseDetails,template,facts,refs,title}){
 const headings={descargos:['DESCARGOS','FUNDAMENTOS DE LOS DESCARGOS'],peticion:['DERECHO DE PETICIÓN','FUNDAMENTOS DE LA PETICIÓN'],alegatos:['ALEGATOS','FUNDAMENTOS DE LOS ALEGATOS'],general:['MEMORIAL','FUNDAMENTOS']};
 const [kind,foundation]=headings[template];
 const para=(f,i)=>`${i+1}. ${f.proposition}\n   Soporte documental: «${f.exact_quote}» [${f.original_name}; ${f.locator}; ${f.document_id.slice(0,8)}; SHA-256 ${f.sha256.slice(0,16)}…].\n   Calificación del equipo: ${f.stance}. ${f.observation||''}`;
 const cite=(r,i)=>`${i+1}. ${r.identifier}, ${r.locator}: «${r.exact_text}». Fuente registrada: ${r.official_url}. Referencia cotejada por abogado en la biblioteca; confirmar vigencia y contexto.`;
 return [
  '777Abogados S.A.S. — BORRADOR SUJETO A REVISIÓN HUMANA',
  `${kind} · ${title}`,
  `Expediente: ${caseDetails.code} · ${caseDetails.title}`,
  `Radicado: ${caseDetails.case_number||'[RADICADO POR DILIGENCIAR]'}`,
  'Despacho o destinatario: [COMPLETAR Y VERIFICAR]',
  'Compareciente, poder y datos de notificación: [COMPLETAR Y VERIFICAR]',
  '',foundation, '',
  'I. FUNDAMENTOS FÁCTICOS (PROPUESTAS DEL EQUIPO; NO SON HECHOS ACREDITADOS AUTOMÁTICAMENTE)',
  ...facts.map(para),
  '', 'II. FUNDAMENTOS JURÍDICOS (FUENTES REGISTRADAS; EXAMINAR RATIO DECIDENDI Y VIGENCIA)',
  ...(refs.length?refs.map(cite):['[Pendiente: incorporar jurisprudencia y normas comprobadas en la biblioteca]']),
  '', 'III. CONFRONTACIÓN JURÍDICA Y PRETENSIONES',
  '[Redactar y motivar por abogado: pertinencia, contradicción probatoria, tipicidad, ilicitud, culpabilidad o presupuestos según la especialidad. NO INFERIR CONCLUSIONES DE ESTA PLANTILLA.]',
  '[Formular peticiones expresas y congruentes; agregar anexos y folios verificados.]',
  '', 'CONTROL DE CALIDAD 777: [ ] Texto, hechos y folios cotejados  [ ] Fuentes y vigencia verificadas  [ ] Competencia y términos comprobados  [ ] Abogado aprobó.',
  'AVISO: Documento de laboratorio generado a partir de registros humanos; no es un concepto jurídico de IA ni está listo para radicar.'
 ].join('\n\n');
}
export async function handleAnalysisRoutes(ctx){
 const {req,res,caseId,sub,user,ip,membership,send,readJson,requiredStr,optionalStr,audit,fail}=ctx;
 if(!sub.startsWith('analysis')&&!/^documents\/[a-zA-Z0-9-]+\/extract$/.test(sub))return false;
 const reply=replyFactory(send,res),lawyer=()=>lawyerOrFail(user,fail);
 if(user.role==='secretaria')fail(403,'El análisis probatorio no está disponible para secretaría');
 const extractMatch=sub.match(/^documents\/([a-zA-Z0-9-]+)\/extract$/);
 if(extractMatch && req.method==='POST'){
  const doc=documentFor(caseId,extractMatch[1],user,membership,fail);
  if(user.role==='auxiliar' && doc.classification==='secreto_profesional')fail(403,'Sin autorización');
  const bytes=fs.readFileSync(path.join(DATA_DIR,'blobs',doc.storage_key));
  if(sha(bytes)!==doc.sha256)fail(500,'Hash del archivo no coincide');
  let extraction;try{extraction=extractText(bytes,doc.mime_type,path.join(DATA_DIR,'blobs',doc.storage_key));}
  catch(e){fail(422,e.message);}
  if(!extraction.text)return reply(422,{error:extraction.needsTool?'Se requiere Poppler/pdftotext en el equipo para extraer PDF.':'No se detectó texto seleccionable: documento escaneado o vacío. Transcribir y cotejar manualmente; no hay OCR.',extractor:extraction.method});
  transaction(()=>{
   run(`INSERT INTO document_extractions(document_id,case_id,text_body,extraction_method,truncated,file_sha256,extracted_by)
     VALUES(?,?,?,?,?,?,?) ON CONFLICT(document_id) DO UPDATE SET
     text_body=excluded.text_body,extraction_method=excluded.extraction_method,truncated=excluded.truncated,
     file_sha256=excluded.file_sha256,extracted_by=excluded.extracted_by,extracted_at=CURRENT_TIMESTAMP`,
     doc.id,caseId,extraction.text,extraction.method,extraction.truncated?1:0,doc.sha256,user.id);
   audit(user.id,'extract_local','document',doc.id,'success',ip,`${extraction.method}; ${extraction.text.length} caracteres; truncado: ${extraction.truncated}`);
  });
  return reply(200,{document_id:doc.id,method:extraction.method,length:extraction.text.length,truncated:extraction.truncated,text_preview:extraction.text.slice(0,5000),externalServices:false});
 }
 if(req.method==='GET'&&sub==='analysis'){
  const docs=all(`SELECT d.id,d.title,d.original_name,d.classification,d.sha256,ex.extraction_method,ex.truncated,
    length(ex.text_body) AS text_length FROM documents d LEFT JOIN document_extractions ex ON ex.document_id=d.id
    WHERE d.case_id=? ORDER BY d.created_at DESC`,caseId).filter(x=>canReadDocument(user.role,x.classification,!!membership.reserved_access));
  const facts=all(`SELECT f.*,d.original_name,d.sha256 FROM analysis_facts f JOIN documents d ON d.id=f.document_id
    WHERE f.case_id=? ORDER BY f.created_at DESC,f.id`,caseId).filter(f=>visibleFact(f,user,membership));
  const drafts=all('SELECT id,title,template,classification,status,version,created_at,approved_at,created_by FROM analysis_drafts WHERE case_id=? ORDER BY created_at DESC',caseId)
      .filter(d=>allowedDraft(d,user,membership)).map(d=>({...d,sources_current:freshDraft(d)}));
  audit(user.id,'list','analysis',caseId,'success',ip);
  return reply(200,{documents:docs,facts,drafts,contrasts:flags(facts),disclaimer:'Los contrastes requieren cotejo humano y no prueban por sí solos una contradicción'});
 }
 const textMatch=sub.match(/^analysis\/documents\/([a-zA-Z0-9-]+)\/text$/);
 if(req.method==='GET'&&textMatch){
  const doc=documentFor(caseId,textMatch[1],user,membership,fail);
  const ex=one('SELECT text_body,extraction_method,truncated FROM document_extractions WHERE document_id=? AND case_id=?',doc.id,caseId);
  if(!ex)fail(404,'Extraiga primero el documento');
  audit(user.id,'read_extracted','document',doc.id,'success',ip);
  return reply(200,{...ex,document_id:doc.id,content:ex.text_body.slice(0,25000),limited:ex.text_body.length>25000});
 }
 if(req.method==='POST'&&sub==='analysis/facts'){
  const b=await readJson(req),docId=requiredStr(b.document_id,'documento',70);
  const doc=documentFor(caseId,docId,user,membership,fail);
  const ex=one('SELECT text_body,file_sha256 FROM document_extractions WHERE document_id=? AND case_id=?',docId,caseId);
  if(!ex||ex.file_sha256!==doc.sha256)fail(409,'Debe extraer una versión íntegra y actual del documento');
  const issue=requiredStr(b.issue_key,'hecho o cuestión',140),locator=requiredStr(b.locator,'página o folio cotejado',120),proposition=requiredStr(b.proposition,'proposición',800);
  const quote=requiredStr(b.exact_quote,'fragmento literal',1800),stance=requiredStr(b.stance,'relación',20);
  const observation=optionalStr(b.observation,'observación',900);
  if(!STANCES.includes(stance))fail(400,'Relación no reconocida');
  if(quote.length<12||!exactTextInSource(quote,ex.text_body))fail(422,'El fragmento debe coincidir literalmente con el texto extraído (se toleran espacios)');
  const id=randomUUID();transaction(()=>{
   run(`INSERT INTO analysis_facts(id,case_id,document_id,issue_key,locator,proposition,exact_quote,stance,classification,observation,quote_hash,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,id,caseId,docId,issue,locator,proposition,quote,stance,doc.classification,observation,sha(quote),user.id);
   audit(user.id,'record_fact','analysis_fact',id,'success',ip);
  });
  return reply(201,{id,reviewed:false,quote_matched:true,interpretation_by_user:true});
 }
 const reviewMatch=sub.match(/^analysis\/facts\/([a-zA-Z0-9-]+)\/review$/);
 if(req.method==='POST'&&reviewMatch){
  lawyer();const b=await readJson(req),note=requiredStr(b.review_note,'nota de cotejo',1000);
  if(note.length<25)fail(400,'Describa cómo cotejó el fragmento y su relevancia (mínimo 25 caracteres)');
  const f=one('SELECT f.*,e.text_body,d.sha256 FROM analysis_facts f JOIN document_extractions e ON e.document_id=f.document_id JOIN documents d ON d.id=f.document_id WHERE f.id=? AND f.case_id=?',reviewMatch[1],caseId);
  if(!f)fail(404,'Ficha no encontrada');
  if(!exactTextInSource(f.exact_quote,f.text_body))fail(409,'El fragmento ya no coincide con el texto almacenado');
  if(f.reviewed_at)fail(409,'El fragmento ya fue revisado; registre una ficha nueva para corregirlo');
  transaction(()=>{run('UPDATE analysis_facts SET reviewed_by=?,review_note=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?',user.id,note,f.id);audit(user.id,'review_fact','analysis_fact',f.id,'success',ip);});
  return reply(200,{ok:true,humanReview:true});
 }
 if(req.method==='POST'&&sub==='analysis/drafts'){
  lawyer();const b=await readJson(req),template=requiredStr(b.template,'tipo de memorial',30),title=requiredStr(b.title,'título',160);
  if(!TEMPLATES.includes(template))fail(400,'Tipo de memorial inválido');
  const c=one('SELECT code,title,case_number FROM cases WHERE id=?',caseId);
  const facts=all(`SELECT f.*,d.original_name,d.sha256 FROM analysis_facts f JOIN documents d ON d.id=f.document_id
   WHERE f.case_id=? AND f.reviewed_at IS NOT NULL ORDER BY f.created_at,f.id LIMIT 30`,caseId);
  if(!facts.length)fail(409,'Se requiere al menos una proposición respaldada por fragmento y revisada por abogado');
  const refs=all(`SELECT r.passage_id,p.locator,p.exact_text,s.identifier,s.official_url,s.revision,s.approved_revision,s.status
   FROM case_legal_references r JOIN legal_passages p ON p.id=r.passage_id JOIN legal_sources s ON s.id=p.source_id
   WHERE r.case_id=? ORDER BY r.created_at LIMIT 20`,caseId).filter(x=>x.status==='revisada'&&x.revision===x.approved_revision);
  const classification=LEVEL[Math.max(LEVEL.indexOf('trabajo'),...facts.map(f=>LEVEL.indexOf(f.classification)))];
  const content=draftText({caseDetails:c,template,facts,refs,title});const id=randomUUID();
  transaction(()=>{
   run('INSERT INTO analysis_drafts(id,case_id,template,title,content,classification,created_by) VALUES(?,?,?,?,?,?,?)',id,caseId,template,title,content,classification,user.id);
   for(const f of facts)run('INSERT INTO draft_evidence_snapshots(draft_id,evidence_kind,evidence_id,source_revision) VALUES(?,?,?,?)',id,'fact',f.id,1);
   for(const r of refs)run('INSERT INTO draft_evidence_snapshots(draft_id,evidence_kind,evidence_id,source_revision) VALUES(?,?,?,?)',id,'legal_passage',r.passage_id,r.revision);
   audit(user.id,'generate_structured_draft','analysis_draft',id,'success',ip,`${template}; hechos: ${facts.length}; referencias: ${refs.length}`);
  });
  return reply(201,{id,status:'borrador',facts_used:facts.length,legal_sources_used:refs.length,aiUsed:false,filingPermitted:false});
 }
 const dmatch=sub.match(/^analysis\/drafts\/([a-zA-Z0-9-]+)(?:\/(.*))?$/);
 if(dmatch){
  const d=one('SELECT * FROM analysis_drafts WHERE id=? AND case_id=?',dmatch[1],caseId);
  if(!d||!allowedDraft(d,user,membership))fail(404,'Borrador no disponible');
  const suffix=dmatch[2]||'';
  if(req.method==='GET'&&!suffix){audit(user.id,'read','analysis_draft',d.id,'success',ip);return reply(200,{item:{...d,sources_current:freshDraft(d)},note:'Borrador orientativo sin análisis generativo; verificar su integridad y adecuación jurídica'});}
  if(req.method==='PATCH'&&!suffix){
   lawyer();if(d.status!=='borrador')fail(409,'El aprobado no es editable; cree un nuevo borrador');
   const b=await readJson(req),content=requiredStr(b.content,'contenido',50000);
   if(content.length<120)fail(400,'El memorial requiere desarrollo suficiente');
   run('UPDATE analysis_drafts SET content=?,version=version+1,edited_at=CURRENT_TIMESTAMP WHERE id=?',content,d.id);
   audit(user.id,'edit','analysis_draft',d.id,'success',ip);
   return reply(200,{ok:true,approved:false});
  }
  if(req.method==='POST'&&suffix==='approve'){
   lawyer();if(d.status!=='borrador')fail(409,'El borrador ya fue aprobado');
   if(!freshDraft(d))fail(409,'Las fuentes han cambiado o ya no están revisadas; cree un borrador actualizado');
   const b=await readJson(req),note=requiredStr(b.approval_note,'nota de aprobación profesional',1500);
   if(note.length<35)fail(400,'Describa el control de hechos, fuentes y términos (mínimo 35 caracteres)');
   transaction(()=>{
    run("UPDATE analysis_drafts SET status='aprobado',approved_by=?,approval_note=?,approved_at=CURRENT_TIMESTAMP WHERE id=?",user.id,note,d.id);
    audit(user.id,'approve_manual','analysis_draft',d.id,'success',ip);
   });
   return reply(200,{ok:true,humanApproved:true,externalFilingPerformed:false,sourceStatusNow:'current'});
  }
  if(req.method==='GET'&&suffix==='download'){
   audit(user.id,'download','analysis_draft',d.id,'success',ip);
   const bytes=Buffer.from(d.content,'utf8');
   res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':`attachment; filename="777-memorial-${d.id.slice(0,8)}.txt"`,'Content-Length':bytes.length,'Cache-Control':'no-store'});
   res.end(bytes);return true;
  }
 }
 return false;
}
