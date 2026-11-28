export const CPNU='https://consultaprocesos.ramajudicial.gov.co:448/api/v2';
const numeric=/^[1-9][0-9]{0,19}$/,docketPattern=/^[0-9]{23}$/;
export const courtKey=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
export async function sourceHash(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(n=>n.toString(16).padStart(2,'0')).join('');}
function text(v,max=1000){if(v==null)return '';if(typeof v!=='string'||v.length>max)throw sourceError('formato','La fuente cambió su formato.');return v.trim();}
function id(v){if(typeof v==='number'&&!Number.isSafeInteger(v)||!numeric.test(String(v)))throw sourceError('formato','Identificador de origen inválido.');return String(v);}
function day(v){if(v==null||v==='')return null;const s=String(v).slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)throw sourceError('formato','Fecha de origen inválida.');return s;}
export function sourceError(code,message,http=null){return Object.assign(Error(message),{sourceCode:code,http});}
function pagination(data,page){const p=data?.paginacion;if(!p||!Number.isInteger(p.cantidadPaginas)||p.cantidadPaginas<0||!Number.isInteger(p.cantidadRegistros)||p.cantidadRegistros<0||!Number.isInteger(p.pagina)||p.pagina!==page)throw sourceError('formato','Paginación de origen no reconocida.');return {pages:Math.max(1,p.cantidadPaginas),total:p.cantidadRegistros};}
async function limitedBytes(res,max){
 const size=Number(res.headers?.get('content-length')||0);if(size>max)throw sourceError('limite','El archivo supera el límite del piloto.');
 if(!res.body?.getReader){const b=new Uint8Array(await res.arrayBuffer());if(b.length>max)throw sourceError('limite','Respuesta demasiado grande.');return b;}
 const reader=res.body.getReader(),chunks=[];let sizeRead=0;try{for(;;){const {done,value}=await reader.read();if(done)break;sizeRead+=value.length;if(sizeRead>max){await reader.cancel();throw sourceError('limite','Respuesta demasiado grande.');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(sizeRead);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
}
export function createCpnuConnector({fetchFn=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),maxRequests=12}={}){
 let requests=0;
 async function get(route,{pdf=false}={}){
  if(++requests>maxRequests)throw sourceError('limite','Se alcanzó el límite de consultas del piloto.');
  if(requests>1)await pause(600);
  let r;try{r=await fetchFn(CPNU+route,{method:'GET',redirect:'error',headers:{Accept:pdf?'application/pdf':'application/json'},signal:AbortSignal.timeout(9000)});}catch{throw sourceError('red','La fuente no respondió o cambió de dirección.');}
  if([401,403,429].includes(r.status))throw sourceError('bloqueado','La fuente restringió la consulta; se pausó la programación.',r.status);
  if(!r.ok)throw sourceError('http','La consulta oficial no pudo completarse.',r.status);
  const ct=r.headers?.get('content-type')||'';
  if(pdf){if(ct.includes('text/html'))throw sourceError('bloqueado','La fuente exige una verificación manual.');const b=await limitedBytes(r,5*1024*1024);if(b.length<8||new TextDecoder().decode(b.slice(0,5))!=='%PDF-')throw sourceError('formato','La descarga no contiene un PDF reconocido.');return b;}
  if(!ct.toLowerCase().includes('json'))throw sourceError('bloqueado','La fuente exige una verificación manual o cambió su respuesta.');
  const b=await limitedBytes(r,2*1024*1024);try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));}catch{throw sourceError('formato','La respuesta de origen no es JSON válido.');}
 }
 async function candidates(docket){
  if(!docketPattern.test(docket))throw sourceError('identidad','Se requiere el radicado completo de 23 dígitos.');
  const d=await get('/Procesos/Consulta/NumeroRadicacion?numero='+docket+'&SoloActivos=false&pagina=1'),p=pagination(d,1);
  if(!Array.isArray(d.procesos)||d.procesos.length>100)throw sourceError('formato','Resultados de proceso no reconocidos.');
  const rows=[];for(const r of d.procesos){if(r.llaveProceso!==docket)continue;if(typeof r.esPrivado!=='boolean')throw sourceError('formato','No se pudo comprobar la reserva del proceso.');rows.push({remote_id:id(r.idProceso),docket:r.llaveProceso,court:text(r.despacho,500),private:r.esPrivado,last_act_on:day(r.fechaUltimaActuacion),subjects:r.esPrivado?'':text(r.sujetosProcesales,5000)});}
  return {candidates:rows,complete:p.pages===1};
 }
 async function inspect(watch){
  const found=await candidates(watch.docket);
  if(!watch.remote_id)return {status:'identificacion_pendiente',...found,acts:[],documents:[],complete:found.complete,requests};
  if(!numeric.test(watch.remote_id))throw sourceError('identidad','Identidad del proceso inválida.');
  const current=found.candidates.find(p=>p.remote_id===watch.remote_id);
  if(!current)return {status:'identificacion_pendiente',...found,acts:[],documents:[],complete:false,identity_changed:true,requests};
  if(current.private)return {status:'reservado',candidates:[{...current,subjects:''}],acts:[],documents:[],complete:false,requests};
  if(current.court!==watch.confirmed_court)return {status:'identificacion_pendiente',...found,acts:[],documents:[],complete:false,identity_changed:true,requests};
  const acts=[],actIds=new Map(),documents=new Map();let complete=found.complete,total=null,pages=1;
  for(let page=1;page<=Math.min(pages,3);page++){
   const d=await get('/Proceso/Actuaciones/'+watch.remote_id+'?pagina='+page),p=pagination(d,page);pages=p.pages;
   if(total!==null&&total!==p.total)complete=false;total=p.total;
   if(!Array.isArray(d.actuaciones)||d.actuaciones.length>100)throw sourceError('formato','Actuaciones de origen no reconocidas.');
   for(const r of d.actuaciones){if(r.llaveProceso!==watch.docket)throw sourceError('identidad','Una actuación corresponde a otro radicado.');if(typeof r.conDocumentos!=='boolean')throw sourceError('formato','Indicador de documentos inválido.');const v={remote_id:id(r.idRegActuacion),docket:r.llaveProceso,act_on:day(r.fechaActuacion),label:text(r.actuacion,1500),note:text(r.anotacion,10000),initial_on:day(r.fechaInicial),final_on:day(r.fechaFinal),registered_on:day(r.fechaRegistro),has_documents:r.conDocumentos};v.hash=await sourceHash(v);if(actIds.has(v.remote_id)){if(actIds.get(v.remote_id)!==v.hash)throw sourceError('formato','La fuente cambió durante la paginación.');complete=false;continue;}actIds.set(v.remote_id,v.hash);acts.push(v);}
  }
  if(pages>3||acts.length!==total)complete=false;
  const ingest=rows=>{if(!Array.isArray(rows)||rows.length>100)throw sourceError('formato','Documentos de origen no reconocidos.');for(const r of rows){const v={remote_id:id(r.idRegDocumento),name:text(r.nombre,500),description:text(r.descripcion,2000),loaded_on:day(r.fechaCarga)};documents.set(v.remote_id,v);}};
  try{ingest(await get('/Proceso/Documentos/'+watch.remote_id));}catch(e){if(e.sourceCode==='bloqueado'||e.sourceCode==='identidad')throw e;complete=false;}
  for(const a of acts.filter(a=>a.has_documents).sort((a,b)=>(b.act_on||'').localeCompare(a.act_on||'')).slice(0,2)){
   try{ingest(await get('/Proceso/DocumentosActuacion/'+a.remote_id));}catch(e){if(e.sourceCode==='bloqueado'||e.sourceCode==='identidad')throw e;complete=false;}
  }
  if(acts.filter(a=>a.has_documents).length>2)complete=false;
  const docs=[];for(const v of documents.values()){v.hash=await sourceHash(v);docs.push(v);}
  return {status:complete?'consultado':'parcial',candidates:[current],acts,documents:docs,complete,requests};
 }
 return {inspect,async download(remoteId){if(!numeric.test(remoteId))throw sourceError('identidad','Documento de origen inválido.');return get('/Descarga/Documento/'+remoteId,{pdf:true});},get requests(){return requests;}};
}
export function changeKind(previousHash,nextHash,baseline){if(previousHash===nextHash)return null;return previousHash?'modificada':baseline?'nueva':'linea_base';}
