export const authorityNames=Object.freeze({corte_constitucional:'Corte Constitucional',consejo_estado:'Consejo de Estado',corte_suprema:'Corte Suprema de Justicia',legislacion:'Legislación colombiana',procuraduria:'Procuraduría General de la Nación'});
const hosts={corte_constitucional:['corteconstitucional.gov.co'],consejo_estado:['consejodeestado.gov.co','ramajudicial.gov.co'],corte_suprema:['cortesuprema.gov.co','ramajudicial.gov.co'],legislacion:['funcionpublica.gov.co','suin-juriscol.gov.co','secretariasenado.gov.co','mintic.gov.co'],procuraduria:['procuraduria.gov.co']};
export function validateOfficialUrl(raw,authority){
 if(typeof raw!=='string'||raw.length>1200||/[\s\\]/.test(raw))throw Error('Use una URL institucional HTTPS válida');
 let u;try{u=new URL(raw);}catch{throw Error('URL inválida');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||!hosts[authority]?.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw Error('El dominio no corresponde a la autoridad elegida');
 return u.href;
}
const kinds=['sentencia','auto','ley','decreto','concepto','otra'];
const limits={title:[3,250],identifier:[2,120],docket:[0,150],topics:[2,400],summary:[5,1500],locator:[0,180],excerpt:[0,2500]};
export function normalizeLegalSource(input){
 if(!input||!kinds.includes(input.kind)||!authorityNames[input.authority])throw Error('Tipo o autoridad inválidos');
 const out={kind:input.kind,authority:input.authority};
 for(const [field,[min,max]] of Object.entries(limits)){
  const v=input[field]??'';
  if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)throw Error('Revise el campo '+field);
  out[field]=v.trim();
 }
 if(Boolean(out.locator)!==Boolean(out.excerpt)||out.locator&&out.locator.length<2||out.excerpt&&out.excerpt.length<5)throw Error('El fragmento necesita un localizador de artículo, página o párrafo');
 out.official_url=validateOfficialUrl(input.official_url,out.authority);
 out.decision_date=input.decision_date||null;
 if(out.decision_date){const t=Date.parse(out.decision_date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(out.decision_date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==out.decision_date)throw Error('Fecha inexistente');}
 if(['sentencia','auto'].includes(out.kind)&&!out.decision_date)throw Error('Indique la fecha de la providencia');
 return out;
}
export function citationText(source){
 if(source?.status!=='revisada'||!source.reviewed_by||!source.reviewed_at||!source.excerpt?.trim()||!source.locator?.trim())throw Error('La cita necesita revisión jurídica, fragmento y localizador');
 const url=validateOfficialUrl(source.official_url,source.authority);
 const details=[authorityNames[source.authority],source.identifier,source.decision_date,source.docket?'rad. '+source.docket:null,source.locator].filter(Boolean).join(', ');
 return '“'+source.excerpt+'”\n'+details+'.\nFuente oficial: '+url+'\nFicha revisada por abogado · revisión '+source.revision+'. Verifique vigencia y pertinencia antes de usarla.';
}
export function isCitationCurrent(reference,source){return Boolean(source&&source.status==='revisada'&&reference.source_id===source.id&&reference.source_revision===source.revision);}
