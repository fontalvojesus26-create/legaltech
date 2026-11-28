export const chatFileLimit=5*1024*1024;
const types={pdf:'application/pdf',txt:'text/plain',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};
export async function inspectChatFile(file){
 const name=String(file?.name||'').replace(/[\x00-\x1f\x7f/\\]/g,'_').trim(),extension=name.split('.').at(-1)?.toLowerCase(),mime=types[extension];
 if(!name||name.length>120||!mime||!Number.isInteger(file.size)||file.size<1||file.size>chatFileLimit||typeof file.arrayBuffer!=='function')throw Error('Adjunta PDF, TXT, PNG o JPG de hasta 5 MiB, con un nombre de hasta 120 caracteres.');
 if(file.type&&file.type!==mime&&file.type!=='application/octet-stream')throw Error('El tipo del archivo no coincide con su extensión.');
 const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length!==file.size)throw Error('No se pudo leer el archivo completo.');
 if(extension==='pdf'&&!new TextDecoder('latin1').decode(bytes.slice(0,1024)).includes('%PDF-')||extension==='png'&&![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)||['jpg','jpeg'].includes(extension)&&!(bytes[0]===255&&bytes[1]===216&&bytes[2]===255))throw Error('El contenido no corresponde al tipo de archivo elegido.');
 if(extension==='txt'){try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('El TXT debe estar codificado como UTF-8.');}if(bytes.includes(0))throw Error('El TXT contiene datos binarios.');}
 const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 return {filename:name,mime_type:mime,size_bytes:bytes.length,sha256};
}
export function chatMessagePage(rows,{after=false}={}){
 if(!Array.isArray(rows)||rows.length>51||rows.some(r=>!Number.isSafeInteger(r.seq)||r.seq<1||typeof r.body!=='string'))throw Error('Página de mensajes inválida.');
 return {messages:rows.slice(0,50).sort((a,b)=>a.seq-b.seq),hasMore:rows.length>50};
}
export function mergeChatMessages(oldRows,newRows){return [...new Map([...oldRows,...newRows].map(m=>[m.seq,m])).values()].sort((a,b)=>a.seq-b.seq);}
export function chatAudience(thread){return thread?.kind==='cliente'?'Compartida con el cliente · los participantes pueden ver todo el historial y sus adjuntos':'Conversación interna · '+({administrativo:'administrativa',trabajo:'trabajo jurídico',reservado:'reservada',secreto_profesional:'secreto profesional'}[thread?.classification]||'audiencia restringida');}
