export const draftStages={borrador:'Borrador',en_revision:'En revisión',aprobado:'Aprobado por abogado',observado:'Con observaciones'};
export const draftClasses={administrativo:'Administrativo',trabajo:'Trabajo jurídico',reservado:'Reservado',secreto_profesional:'Secreto profesional'};
export const draftTemplates={memorial:'Memorial de trámite',solicitud_documentos:'Solicitud de documentos',informe_interno:'Informe interno',libre:'Escrito libre'};
export function draftTemplate(key,{caseTitle='',day=''}={}){
 if(!Object.hasOwn(draftTemplates,key))throw Error('Plantilla de escrito inválida');
 const head=`${day||'[COMPLETAR ciudad y fecha]'}\n\nReferencia: ${caseTitle}\n`;
 const content={
  memorial:`Señores\n[COMPLETAR despacho destinatario]\n\nAsunto: [COMPLETAR solicitud concreta]\n\n[COMPLETAR identificación del compareciente y calidad en la que actúa]\n\nSOLICITUD\n[COMPLETAR petición concreta]\n\nHECHOS Y SOPORTES\n[COMPLETAR hechos verificables y referencias de las fuentes vinculadas]\n\nFUNDAMENTO\n[COMPLETAR análisis revisado por el abogado]\n\nANEXOS\n[COMPLETAR anexos realmente disponibles]\n\nNOTIFICACIONES\n[COMPLETAR datos autorizados de contacto]\n\nAtentamente\n[COMPLETAR firma y datos profesionales]`,
  solicitud_documentos:`Destinatario\n[COMPLETAR persona o entidad destinataria]\n\nSOLICITUD\n[COMPLETAR documentos que se solicitan, con identificación precisa]\n\nRELACIÓN CON EL EXPEDIENTE\n[COMPLETAR propósito y hechos verificables]\n\nFORMA DE ENTREGA\n[COMPLETAR canal y datos de contacto autorizados]\n\nANEXOS\n[COMPLETAR anexos disponibles]\n\nAtentamente\n[COMPLETAR identificación y firma]`,
  informe_interno:`OBJETO\n[COMPLETAR propósito y alcance del informe]\n\nHECHOS VERIFICADOS\n[COMPLETAR hechos y referencias de las fuentes vinculadas]\n\nDOCUMENTOS Y LIMITACIONES\n[COMPLETAR documentos revisados y evidencia faltante]\n\nANÁLISIS\n[COMPLETAR análisis del abogado]\n\nPRÓXIMAS GESTIONES\n[COMPLETAR gestiones, responsables y fechas revisadas]\n\nElaborado por\n[COMPLETAR nombre y cargo]`,
  libre:'[COMPLETAR destinatario, objeto, hechos, solicitud o análisis y firma]'
 };
 return{title:draftTemplates[key],body:head+'\n'+content[key]};
}
export function nextReferenceLabel(refs){const highest=Math.max(0,...refs.map(r=>Number(String(r.label||'').slice(1))||0));if(highest>=9999)throw Error('Cree un escrito nuevo para vincular más fuentes');return 'F'+(highest+1);}
export function draftReferenceRequests(refs){return refs.map(r=>({label:r.label,kind:r.kind,source_id:r.source_id,quote:r.quote||''}));}
export function missingDraftCitations(body,refs){return[...new Set([...String(body).matchAll(/\[(F[0-9]+)\]/g)].map(m=>m[1]))].filter(label=>!refs.some(r=>r.label===label));}
export function compareDraftText(before,after){
 const old=String(before).split(/\r?\n/),current=String(after).split(/\r?\n/);let start=0,end=0;
 while(start<old.length&&start<current.length&&old[start]===current[start])start++;
 while(end<old.length-start&&end<current.length-start&&old[old.length-1-end]===current[current.length-1-end])end++;
 return{changed:before!==after,unchangedPrefix:start,unchangedSuffix:end,removed:old.slice(start,old.length-end),added:current.slice(start,current.length-end)};
}
function checkedPayload(payload){
 const v=payload?.version;
 if(!v||typeof v.title!=='string'||typeof v.body!=='string'||!Array.isArray(v.source_refs))throw Error('Escrito no disponible para exportar');
 if(payload.approved_export&&(v.stage!=='aprobado'||!v.review_confirmed||!v.reviewed_by||!v.reviewed_at||(payload.source_checks||[]).some(s=>!s.ok)))throw Error('La exportación requiere una aprobación válida');
 return v;
}
function dateLabel(iso){const d=new Date(iso);if(!Number.isFinite(d.valueOf()))return String(iso||'');return d.toLocaleString('es-CO',{timeZone:'America/Bogota'});}
export function draftExportText(payload){
 const v=checkedPayload(payload),approved=payload.approved_export===true;
 const lines=[approved?'VERSIÓN CON REVISIÓN REGISTRADA':'BORRADOR — REQUIERE REVISIÓN DEL ABOGADO',v.title,`Expediente: ${payload.case_title||''}`,`Versión ${v.revision} · ${draftClasses[v.classification]}`,v.body,'FUENTES VINCULADAS PARA REVISIÓN',...v.source_refs.map(r=>`[${r.label}] ${r.title}\n${r.locator}\n${r.quote}`)];
 if(!v.source_refs.length)lines.push('No hay fuentes vinculadas.');
 lines.push('CONTROL DE LA VERSIÓN',`Exportación: ${dateLabel(payload.exported_at)}`,`Contenido: ${v.content_sha256}`,`Registro: ${v.id}`);
 if(approved)lines.push(`Revisión registrada por ${payload.reviewer_name||'abogado autorizado'} · ${dateLabel(v.reviewed_at)}`,v.review_note,'La revisión corresponde a esta versión. Los cambios posteriores requieren una nueva revisión.');
 else lines.push('Documento de trabajo. No constituye una versión aprobada para uso externo.');
 return lines.join('\n\n');
}
export function draftExportFilename(payload,extension){const v=checkedPayload(payload);if(!['docx','txt'].includes(extension))throw Error('Formato inválido');const title=v.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||'escrito';return(payload.approved_export?'revisado-':'borrador-')+title+'-v'+v.revision+'.'+extension;}
function xml(text){
 const s=String(text??'');for(const c of s){const n=c.codePointAt(0);if(n<32&&![9,10,13].includes(n)||n>=0xd800&&n<=0xdfff||n===0xfffe||n===0xffff)throw Error('El escrito contiene caracteres incompatibles con Word');}
 return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
}
const encoder=new TextEncoder();
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function storedZip(entries){
 const parts=[],central=[];let offset=0,centralSize=0;
 for(const[name,text]of entries){const filename=encoder.encode(name),data=encoder.encode(text),crc=crc32(data),local=new Uint8Array(30+filename.length),v=new DataView(local.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,filename.length,true);local.set(filename,30);parts.push(local,data);
  const item=new Uint8Array(46+filename.length),d=new DataView(item.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,filename.length,true);d.setUint32(42,offset,true);item.set(filename,46);central.push(item);centralSize+=item.length;offset+=local.length+data.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 const result=new Uint8Array(offset+centralSize+22);let cursor=0;for(const part of [...parts,...central,end]){result.set(part,cursor);cursor+=part.length;}return result;
}
export function draftExportDocx(payload){
 const v=checkedPayload(payload),approved=payload.approved_export===true;
 const para=(text,style='Normal',pageBreak=false)=>`<w:p><w:pPr><w:pStyle w:val="${style}"/>${pageBreak?'<w:pageBreakBefore/>':''}</w:pPr><w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
 const body=[...(!approved?[para('BORRADOR REQUIERE REVISIÓN DEL ABOGADO','Notice')]:[]),para(v.title,'Title'),para('Expediente: '+(payload.case_title||''),'Subtitle'),...v.body.split(/\r\n|[\r\n\f]/).map(line=>para(line,line.length===0?'Spacer':line.length>2&&line.length<70&&/^[A-ZÁÉÍÓÚÑ0-9 ]+$/.test(line)?'Heading2':'Normal')),para('Fuentes vinculadas para revisión','Heading1',true)];
 for(const r of v.source_refs)body.push(para('['+r.label+'] '+r.title,'Heading2'),para(r.locator,'Subtitle'),...r.quote.split(/\r\n|[\r\n\f]/).map(line=>para(line,'Quote')));
 if(!v.source_refs.length)body.push(para('No hay fuentes vinculadas.'));
 body.push(para('Control de la versión','Heading1'),para(`Versión ${v.revision} · ${draftClasses[v.classification]}`),para(`Exportación ${dateLabel(payload.exported_at)}`));
 if(approved)body.push(para(`Revisión registrada por ${payload.reviewer_name||'abogado autorizado'} el ${dateLabel(v.reviewed_at)}`),para(v.review_note),para('La revisión corresponde a esta versión. Los cambios posteriores requieren una nueva revisión.'));
 else body.push(para('Documento de trabajo. No constituye una versión aprobada para uso externo.'));
 body.push(para('Huella del contenido '+v.content_sha256,'Small'),para('Registro de la versión '+v.id,'Small'));
 const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',w='http://schemas.openxmlformats.org/wordprocessingml/2006/main',rels='http://schemas.openxmlformats.org/package/2006/relationships';
 const footer=approved?`777 Legaltech · Versión ${v.revision} con revisión registrada`:'BORRADOR · REQUIERE REVISIÓN DEL ABOGADO';
 const styles=`<w:styles xmlns:w="${w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/><w:color w:val="000000"/><w:lang w:val="es-CO"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/><w:widowControl/></w:pPr></w:pPrDefault></w:docDefaults>${[['Normal','24',false],['Title','32',true],['Subtitle','22',false],['Heading1','26',true],['Heading2','24',true],['Quote','22',false],['Small','21',false],['Spacer','4',false],['Notice','24',true]].map(([id,size,bold])=>`<w:style w:type="paragraph" w:styleId="${id}"${id==='Normal'?' w:default="1"':''}><w:name w:val="${id}"/>${id!=='Normal'?'<w:basedOn w:val="Normal"/>':''}<w:pPr>${['Title','Heading1','Heading2'].includes(id)?'<w:keepNext/><w:spacing w:before="180" w:after="120"/>':''}${id==='Quote'?'<w:ind w:left="300"/>':''}${id==='Spacer'?'<w:spacing w:before="0" w:after="0" w:line="80" w:lineRule="exact"/>':''}</w:pPr><w:rPr><w:color w:val="000000"/><w:sz w:val="${size}"/>${bold?'<w:b/>':''}</w:rPr></w:style>`).join('')}</w:styles>`;
 return storedZip([
  ['[Content_Types].xml',decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'],
  ['_rels/.rels',decl+`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
  ['word/document.xml',decl+`<w:document xmlns:w="${w}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ['word/styles.xml',decl+styles],
  ['word/_rels/document.xml.rels',decl+`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`],
  ['word/footer1.xml',decl+`<w:ftr xmlns:w="${w}">${para(footer,'Small')}</w:ftr>`]
 ]);
}
