import {isIsoDay} from './agenda-calendar.mjs';

// Seed for human review; this module does not change the live term calculator.
export const CLOSURE_CATALOG_VERSION='co-cierres-muestra-20261203-v1';
const soledadSource='https://www.ramajudicial.gov.co/documents/2298212/212901390/ACUERDO%2BNo.%2BCSJATA26-232.pdf/3c0ad2e0-2859-91bd-5d7c-0482d115c7c5?t=1789153064529#page=4';
const barranquillaSource='https://www.ramajudicial.gov.co/documents/2298212/212901390/ACUERDO%2BNo.%2BCSJATA26-235.pdf/4252627c-995f-6bee-037e-f1cc2ac49b66?t=1789153076357#page=3';
const reactivationSource='https://actosadministrativos.ramajudicial.gov.co/Home/DetalleActoAdministrativo/19906';
const nationalSource='https://publicacionesprocesales.ramajudicial.gov.co/c/document_library/get_file?groupId=6098902&uuid=1c4c9353-5d24-39ea-38ee-d98c22e8111b#page=2';

const records=[
 {act:'CSJATA26-232',scope:'despacho',court:'087584003004',from:'2026-09-15',to:'2026-09-18',
  effect:'suspension_con_excepciones',source:soledadSource,
  note:'El acto exceptúa tutelas e incidentes de desacato en curso y conserva los turnos de hábeas corpus.'},
 ...[[1,28,29],[2,24,25],[3,22,23],[4,18,18],[4,21,21],[5,16,17],[6,14,15]]
 .map(([n,start,end])=>({act:'CSJATA26-235',scope:'despacho',court:'08001333300'+n,
  from:'2026-09-'+start,to:'2026-09-'+end,effect:'cierre_fisico_sin_suspension',
  source:n<=3?barranquillaSource.replace('#page=3','#page=4'):barranquillaSource,
  note:'No suspende términos. La atención y la sede temporal deben verificarse en el aviso del despacho.'})),
 {act:'PCSJA26-12615',scope:'nacional',court:null,from:'2026-11-13',to:'2026-11-16',
  effect:'suspension_con_excepciones',source:nationalSource,
  note:'Verificar tutela con medida provisional, hábeas corpus, control de garantías con persona capturada y demás actuaciones con personas privadas de la libertad. El PCSJA26-12616 terminó esta medida desde el día 17, inclusive.'},
 {act:'PCSJA26-12616',scope:'nacional',court:null,from:'2026-11-17',to:'2026-11-17',
  effect:'terminacion_de_suspension',source:reactivationSource,
  note:'Desde el 17, inclusive, termina la medida general del PCSJA26-12615. No certifica que un despacho o proceso particular carezca de otras restricciones.'}
];

export function findJudicialClosureNotices({officeCode=null,from,to}={}){
 if(!isIsoDay(from)||!isIsoDay(to)||from>to)throw new Error('Indica un intervalo válido de días');
 if(officeCode!==null&&(typeof officeCode!=='string'||!/^\d{12}$/.test(officeCode)))throw new Error('Indica el código oficial de 12 dígitos del despacho');
 const notices=records.filter(r=>r.from<=to&&r.to>=from&&(r.scope==='nacional'||r.court===officeCode));
 return {
  catalogVersion:CLOSURE_CATALOG_VERSION,coverage:'parcial',requiresLegalReview:true,
  notices:notices.map(r=>({...r})),
  warning:officeCode===null?'Sin código de despacho: solo se muestran avisos nacionales de la muestra.':'Una búsqueda sin coincidencias no acredita que no existan cierres.'
 };
}
