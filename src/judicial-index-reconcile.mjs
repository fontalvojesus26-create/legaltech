import {isIsoDay} from './agenda-calendar.mjs';

const sources=['datos_abiertos','relatoria'];
function normalize(row,fromIndex){
 if(!row||typeof row!=='object'||Array.isArray(row))throw Error('fila no válida');
 const input=fromIndex?row.fecha_sentencia:row.date;
 const date=typeof input==='string'&&fromIndex?input.replace(/T00:00:00(?:\.0{1,3})?$/,''):input;
 if(!isIsoDay(date)||date<'2000-01-01')throw Error('fecha no válida');
 const raw=fromIndex?row.sentencia:row.id;
 const parts=typeof raw==='string'&&/^(SU|C|T)[ -]*([0-9]{1,5})\s*[-/]\s*([0-9]{2}|[0-9]{4})$/i.exec(raw.trim());
 if(!parts||Number(parts[2])===0)throw Error('identificador no válido');
 const type=parts[1].toUpperCase(), serial=String(Number(parts[2])).padStart(3,'0'),year=date.slice(0,4);
 if(parts[3]!==year.slice(-parts[3].length))throw Error('año incompatible con el identificador');
 if(fromIndex&&row.sentencia_tipo?.trim?.().toUpperCase()!==type)throw Error('tipo incompatible con el identificador');
 if(row.sala!=null&&(typeof row.sala!=='string'||row.sala.length>120))throw Error('sala no válida');
 let url=null;
 if(!fromIndex){
  if(typeof row.url!=='string')throw Error('URL oficial no válida');
  const u=new URL(row.url);
  const expected=('/relatoria/'+year+'/'+type+'-'+serial+'-'+year.slice(2)).toLowerCase();
  if(u.origin!=='https://www.corteconstitucional.gov.co'||u.username||u.password||u.search||u.hash||
   ![expected,expected+'.htm'].includes(u.pathname.toLowerCase()))throw Error('URL oficial no válida');
  url=u.href;
 }
 return {id:type+'-'+serial+'/'+year,type,date,url,sala:row.sala?.normalize('NFC').trim().replace(/\s+/g,' ')||null};
}

/** Reconciles supplied verified public metadata; does not retrieve or verify judgment text. */
export function reconcileJudicialIndex(indexRows,relatoriaRows){
 if(!Array.isArray(indexRows)||!Array.isArray(relatoriaRows))throw TypeError('se requieren dos listas');
 const groups=new Map(),rejected=[];
 for(const [i,rows] of [indexRows,relatoriaRows].entries()){
  rows.forEach((row,offset)=>{
   let entry;
   try{entry=normalize(row,i===0);}catch(e){rejected.push({source:sources[i],offset,reason:e.message});return;}
   if(!groups.has(entry.id))groups.set(entry.id,[[],[]]);
   groups.get(entry.id)[i].push(entry);
  });
 }
 const records=[...groups.keys()].sort().map(id=>{
  const groupsForId=groups.get(id), all=groupsForId.flat();
  const distinctDates=[...new Set(all.map(r=>r.date))].sort();
  const salas=all.map(r=>r.sala).filter(Boolean);
  const conflicts=[];
  if(distinctDates.length>1)conflicts.push('fecha');
  if(new Set(salas.map(s=>s.toLocaleLowerCase('es-CO'))).size>1)conflicts.push('sala');
  const found=sources.filter((_,i)=>groupsForId[i].length);
  const duplicateSources=sources.filter((_,i)=>groupsForId[i].length>1);
  const officialUrls=groupsForId[1].map(r=>r.url).sort((a,b)=>Number(!a.endsWith('.htm'))-Number(!b.endsWith('.htm'))||(a<b?-1:a>b?1:0));
  return {id,type:all[0].type,authority:'Corte Constitucional de Colombia',sources:found,duplicateSources,conflicts,
   status:conflicts.length?'conflict':found.length===2?'both':groupsForId[1].length?'relatoria_only':'index_only',
   date:distinctDates.length===1?distinctDates[0]:null,
   sala:conflicts.includes('sala')?null:groupsForId[1].find(r=>r.sala)?.sala??salas[0]??null,
   officialUrl:conflicts.length?null:officialUrls[0]??null,...(distinctDates.length>1?{dateCandidates:distinctDates}:{})};
 });
 return {records,rejected};
}
