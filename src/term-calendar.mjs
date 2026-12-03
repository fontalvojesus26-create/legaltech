import {isIsoDay}from './agenda-calendar.mjs';
export const TERM_RULE='co-cgp-dias-colectiva-v1-20261102';
export const TERM_CALENDAR='co-judicial-2026-2028-v2';
export const TERM_SOURCES=[
 {title:'CGP, artículo 118',url:'https://normograma.dian.gov.co/dian/compilacion/docs/ley_1564_2012.htm#118'},
 {title:'Festivos nacionales: Ley 51 de 1983',url:'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=4954'},
 {title:'Vacancia judicial: Ley 31 de 1971 y sentencia C-063/96',url:'https://www.corteconstitucional.gov.co/relatoria/1996/c-063-96.htm'},
 {title:'Régimen de vacaciones: Ley 270, artículo 146 modificado en 2024',url:'https://cancilleria.gov.co/normograma/compilacion/docs/ley_0270_1996.htm#146'},
 {title:'17 de diciembre: Decreto 2780 de 1985, artículo 1',url:'https://sidn.ramajudicial.gov.co/SIDN/NORMATIVA/TEXTOS_COMPLETOS/5_DECRETOS/DECRETOS%201985/Decreto%202780%20de%201985%20%28Establece%20el%20d%C3%ADa%20judicial%29.pdf'},
 {title:'Día judicial: Decreto 3701 de 1985, artículo 7',url:'https://sidn.ramajudicial.gov.co/SIDN/NORMATIVA/TEXTOS_COMPLETOS/5_DECRETOS/DECRETOS%201985/Decreto%203701%20de%201985%20%28Recoocimientos%20honor%C3%ADficos%20a%20los%20empleados%20de%20la%20Rama%20Judicial%29.pdf'},
 {title:'Ley 2578 de 2026, artículo 6: festivo nacional de Chiquinquirá',url:'https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202578%20DEL%2001%20DE%20JUNIO%20DE%202026.pdf#page=2'}
];
export const CPACA_RULE="co-cpaca-traslado-inicial-199-v1-20261102";
export const CPACA_BASIS="CPACA, artículos 172, 199 (Ley 2080 de 2021, art. 48) y 306; CGP, art. 118 y Ley 4 de 1913, art. 62.";
export const CPACA_SOURCES=[{"title": "CPACA, artículo 172: traslado inicial", "url": "https://normograma.dian.gov.co/dian/compilacion/docs/ley_1437_2011.htm#172"}, {"title": "CPACA, artículo 199: notificación personal electrónica", "url": "https://normograma.dian.gov.co/dian/compilacion/docs/ley_1437_2011.htm#199"}, {"title": "CPACA, artículo 306: integración normativa", "url": "https://normograma.dian.gov.co/dian/compilacion/docs/ley_1437_2011.htm#306"}, {"title": "Ley 4 de 1913, artículo 62: días hábiles", "url": "https://apps.procuraduria.gov.co/normograma/compilacion/docs/ley_0004_1913.htm#62"}];
export const CPACA_APPEAL_RULE='co-cpaca-apelacion-sentencia-247-v1-20261102';
export const CPACA_APPEAL_MODE='art247_sentencia_fuera_audiencia';
export const CPACA_APPEAL_BASIS='CPACA, artículo 247 numeral 1 (Ley 2080 de 2021, art. 67) y artículo 306. CGP, art. 118 y Ley 4 de 1913, art. 62.';
export const CPACA_APPEAL_SOURCES=[{"title": "CPACA, artículo 247: apelación contra sentencias", "url": "https://normograma.dian.gov.co/dian/compilacion/docs/ley_1437_2011.htm#247"}, {"title": "CPACA, artículo 306: integración normativa", "url": "https://normograma.dian.gov.co/dian/compilacion/docs/ley_1437_2011.htm#306"}, {"title": "Ley 4 de 1913, artículo 62: días hábiles", "url": "https://apps.procuraduria.gov.co/normograma/compilacion/docs/ley_0004_1913.htm#62"}];
const cpacaProfiles=new Map([
 [CPACA_RULE,{days:30,basis:CPACA_BASIS,mode:'art199_electronica',error:'Confirma el primer día del traslado CPACA y los 30 días del perfil'}],
 [CPACA_APPEAL_RULE,{days:10,basis:CPACA_APPEAL_BASIS,mode:CPACA_APPEAL_MODE,error:'Confirma el primer día de la apelación CPACA y los 10 días del perfil'}]
]);
export function shiftDay(day,delta){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);}
export function easterDay(year){
 if(!Number.isInteger(year)||year<2026||year>2028)throw Error('Calendario disponible de 2026 a 2028');
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
 return year+'-'+String(Math.floor(n/31)).padStart(2,'0')+'-'+String(n%31+1).padStart(2,'0');
}
export function nationalHolidays(year){
 const easter=easterDay(year),rows=[];
 const add=(date,label,monday=false,source=TERM_SOURCES[1].url)=>{if(monday){const dow=new Date(date+'T00:00:00Z').getUTCDay();date=shiftDay(date,(8-dow)%7);}rows.push({day:date,kind:'festivo',label,source});};
 for(const [md,label]of [['01-01','Año Nuevo'],['05-01','Día del Trabajo'],['07-20','Independencia'],['08-07','Batalla de Boyacá'],['12-08','Inmaculada Concepción'],['12-25','Navidad']])add(year+'-'+md,label);
 for(const [md,label]of [['01-06','Reyes Magos'],['03-19','San José'],['06-29','San Pedro y San Pablo'],['08-15','Asunción'],['10-12','12 de octubre'],['11-01','Todos los Santos'],['11-11','Independencia de Cartagena']])add(year+'-'+md,label,true);
 add(year+'-07-09','Nuestra Señora del Rosario de Chiquinquirá',true,TERM_SOURCES[6].url);
 add(shiftDay(easter,-3),'Jueves Santo');add(shiftDay(easter,-2),'Viernes Santo');
 for(const [offset,label]of [[39,'Ascensión'],[60,'Corpus Christi'],[68,'Sagrado Corazón']])add(shiftDay(easter,offset),label,true);
 return rows.sort((a,b)=>(a.day<b.day?-1:a.day>b.day?1:0)||(a.label<b.label?-1:a.label>b.label?1:0));
}
export function judicialCalendar(){
 const rows=[];
 for(const year of [2026,2027,2028]){
  rows.push(...nationalHolidays(year));
  for(let day=year+'-01-01';day<=year+'-01-10';day=shiftDay(day,1))rows.push({day,kind:'vacancia',label:'Vacancia colectiva de fin de año',source:TERM_SOURCES[2].url});
  for(let day=year+'-12-20';day<=year+'-12-31';day=shiftDay(day,1))rows.push({day,kind:'vacancia',label:'Vacancia colectiva de fin de año',source:TERM_SOURCES[2].url});
  for(let i=-7;i<=0;i++)rows.push({day:shiftDay(easterDay(year),i),kind:'vacancia',label:'Vacancia de Semana Santa',source:TERM_SOURCES[2].url});
  rows.push({day:year+'-12-17',kind:'civico',label:'Día de la Rama Judicial',source:TERM_SOURCES[4].url});
 }
 return rows.sort((a,b)=>(a.day<b.day?-1:a.day>b.day?1:0)||(a.kind<b.kind?-1:a.kind>b.kind?1:0)||(a.label<b.label?-1:a.label>b.label?1:0));
}
export function normalizeTermInput(input){
 const cpaca=cpacaProfiles.get(input?.rule_version),first=cpaca?input.first_day:null;
 if(cpaca){
  if(!isIsoDay(first)||input.days!==cpaca.days||input.basis!==cpaca.basis||input.notification_mode!==cpaca.mode)throw Error(cpaca.error);
  const base=shiftDay(first,-1);if(input.base_on!==undefined&&input.base_on!==base)throw Error('Fecha base discordante');
  input={...input,base_on:base};
 }

 if(!input||(input.rule_version!==TERM_RULE&&!cpaca)||input.calendar_version!==TERM_CALENDAR||!isIsoDay(input.base_on)||input.base_on<'2026-01-01'||input.base_on>'2028-12-30'||!Number.isInteger(input.days)||input.days<1||input.days>180||input.confirm_scope!==true||input.confirm_calendar!==true)throw Error('Confirma el perfil, el calendario y la fecha inicial dentro del alcance');
 for(const [key,min,max]of [['title',3,250],['court',3,300],['basis',10,500],['trigger_note',10,1500],['calendar_note',10,1500]])if(typeof input[key]!=='string'||input[key].trim().length<min||input[key].length>max)throw Error('Completa actuación, despacho, fundamento y constancias');
 if(!Array.isArray(input.closures)||input.closures.length>20)throw Error('Registra hasta 20 períodos de cierre');
 const closures=input.closures.map(c=>{
  let u;try{u=new URL(c.source);}catch{throw Error('El cierre necesita una fuente oficial HTTPS');}
  if(!isIsoDay(c.from)||!isIsoDay(c.to)||c.from>c.to||c.from<'2026-01-01'||c.to>'2028-12-31'||(Date.parse(c.to)-Date.parse(c.from))/86400000>366||typeof c.reason!=='string'||c.reason.trim().length<5||c.reason.length>250||u.protocol!=='https:'||!u.hostname.endsWith('.gov.co')||u.username||u.password||u.port||/\s/.test(c.source)||c.source.length>1200)throw Error('Verifica fechas, motivo y fuente oficial del cierre');
  return{from:c.from,to:c.to,reason:c.reason.trim(),source:c.source};
 });
 return{rule_version:input.rule_version,calendar_version:TERM_CALENDAR,base_on:input.base_on,...(cpaca?{first_day:first,notification_mode:cpaca.mode}:{}),days:input.days,...Object.fromEntries(['title','court','basis','trigger_note','calendar_note'].map(k=>[k,input[k].trim()])),confirm_scope:true,confirm_calendar:true,closures};
}
export function calculateTerm(input){
 const params=normalizeTermInput(input),calendar=judicialCalendar(),steps=[];let count=0,day=params.base_on;
 for(let guard=0;guard<540&&count<params.days;guard++){
  day=shiftDay(day,1);if(day>'2028-12-31')throw Error('El vencimiento supera el calendario validado de 2028');
  const reasons=calendar.filter(r=>r.day===day).map(({kind,label,source})=>({kind,label,source}));
  const dow=new Date(day+'T00:00:00Z').getUTCDay();if(dow===0||dow===6)reasons.unshift({kind:'fin_semana',label:dow===0?'Domingo':'Sábado',source:TERM_SOURCES[0].url});
  for(const closure of params.closures)if(day>=closure.from&&day<=closure.to)reasons.push({kind:'cierre',label:closure.reason,source:closure.source});
  const included=reasons.length===0;if(guard===0&&params.first_day&&!included)throw Error('El primer día cotejado debe ser hábil según este calendario');if(included)count++;steps.push({day,included,count,reasons});
 }
 if(count!==params.days)throw Error('El cómputo supera el máximo de 540 días calendario');
 return{rule_version:params.rule_version,calendar_version:TERM_CALENDAR,base_on:params.base_on,...(params.first_day?{first_day:params.first_day,notification_mode:params.notification_mode}:{}),days:params.days,due_on:day,steps};
}
