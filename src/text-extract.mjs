// Extracción LOCAL, sin conexión ni proveedores de IA. No es OCR y no identifica pruebas.
import { inflateRawSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
const LIMIT=100_000, UNZIP_LIMIT=2*1024*1024;
function finish(text,method){
  const normalized=text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').trim();
  if(!normalized) return {text:'',method,empty:true,truncated:false};
  return {text:normalized.slice(0,LIMIT),method,truncated:normalized.length>LIMIT,empty:false};
}
function xmlUnescape(s){return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(full,name)=>{
  if(name[0]==='#'){try{const cp=name[1].toLowerCase()==='x'?parseInt(name.slice(2),16):parseInt(name.slice(1),10);return String.fromCodePoint(cp);}catch{return full;}}
  return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[name]||full;
 });}
function docxXml(buffer){
 let eocd=-1;for(let pos=buffer.length-22;pos>=Math.max(0,buffer.length-66000);pos--){if(buffer.readUInt32LE(pos)===0x06054b50){eocd=pos;break;}}
 if(eocd<0)throw Error('DOCX: directorio ZIP no reconocido');
 const count=buffer.readUInt16LE(eocd+10),start=buffer.readUInt32LE(eocd+16);
 if(count>10000)throw Error('DOCX: demasiadas entradas');let offset=start;
 for(let i=0;i<count;i++){
   if(offset+46>buffer.length||buffer.readUInt32LE(offset)!==0x02014b50)throw Error('DOCX: directorio incompleto');
   const method=buffer.readUInt16LE(offset+10),size=buffer.readUInt32LE(offset+20),uncompressed=buffer.readUInt32LE(offset+24);
   const nameLen=buffer.readUInt16LE(offset+28),extraLen=buffer.readUInt16LE(offset+30),commentLen=buffer.readUInt16LE(offset+32);
   const local=buffer.readUInt32LE(offset+42),name=buffer.toString('utf8',offset+46,offset+46+nameLen);
   offset+=46+nameLen+extraLen+commentLen;
   if(name!=='word/document.xml')continue;
   if(uncompressed>UNZIP_LIMIT||size>UNZIP_LIMIT)throw Error('DOCX: texto descomprimido demasiado grande');
   if(local+30>buffer.length||buffer.readUInt32LE(local)!==0x04034b50)throw Error('DOCX: entrada local inválida');
   const begin=local+30+buffer.readUInt16LE(local+26)+buffer.readUInt16LE(local+28);
   if(begin+size>buffer.length)throw Error('DOCX: datos truncados');
   const compressed=buffer.subarray(begin,begin+size);
   const xml=method===0?compressed:method===8?inflateRawSync(compressed,{maxOutputLength:UNZIP_LIMIT}):null;
   if(!xml)throw Error('DOCX: compresión no soportada');
   return xml.toString('utf8');
 }
 throw Error('DOCX: falta word/document.xml');
}
export function extractText(buffer,mime,absolutePath){
 if(mime==='text/plain'){
   const decoder=new TextDecoder('utf-8',{fatal:true});
   return finish(decoder.decode(buffer),'txt-utf8');
 }
 if(mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
   const xml=docxXml(buffer);
   const text=xml.replace(/<w:tab\b[^>]*\/>/gi,'\t').replace(/<w:br\b[^>]*\/>/gi,'\n')
     .replace(/<\/w:p>/gi,'\n').replace(/<\/w:tr>/gi,'\n').replace(/<\/w:tc>/gi,'\t')
     .replace(/<[^>]+>/g,'');
   return finish(xmlUnescape(text),'docx-local');
 }
 if(mime==='application/pdf'){
   const tool=spawnSync('pdftotext',['-layout','-enc','UTF-8','--',absolutePath,'-'],{encoding:'utf8',timeout:12000,maxBuffer:3*1024*1024,windowsHide:true});
   if(tool.error?.code==='ENOENT')return {text:'',method:'pdf-no-pdftotext',empty:true,truncated:false,needsTool:true};
   if(tool.error||tool.status!==0)throw Error('PDF: no fue posible extraer texto. Confirme que el archivo es válido');
   return finish(tool.stdout||'','pdftotext-local');
 }
 throw Error('Formato no admitido para extracción');
}
export function exactTextInSource(quote,source){
 // Solo normalización de espacios; no similitud semántica ni inferencia.
 const norm=s=>s.normalize('NFC').replace(/\s+/g,' ').trim();
 return norm(source).includes(norm(quote));
}
