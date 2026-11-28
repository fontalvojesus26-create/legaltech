// Semáforo preventivo de fechas introducidas por el equipo jurídico. NO calcula términos legales.
const strictIso = value => {
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const t=Date.parse(value+'T00:00:00.000Z');
 return Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===value;
};
export function todayBogota(date = new Date()) {
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
export function buildDeadlineBoard(rows,{today=todayBogota(),windowDays=7}={}){
 if(!strictIso(today)||!Number.isInteger(windowDays)||windowDays<1||windowDays>60)throw Error('Fecha base o ventana inválida');
 if(!Array.isArray(rows))throw Error('Los términos deben ser una lista');
 const cutoff=Date.parse(today+'T00:00:00Z')+windowDays*86400000;
 const items=rows.filter(row=>strictIso(row.due_on)).map(row=>{
  const ms=Date.parse(row.due_on+'T00:00:00Z');
  const status=row.completed_at?'cumplido':row.due_on<today?'vencido':ms<cutoff?'proximo':'posterior';
  return {...row,status,unreviewed:!row.reviewed_at};
 }).sort((a,b)=>a.due_on.localeCompare(b.due_on));
 const counts={vencido:0,proximo:0,posterior:0,cumplido:0,sin_revision:0};
 for(const d of items){counts[d.status]++;if(!d.completed_at&&d.unreviewed)counts.sin_revision++;}
 return {items,counts,invalidDates:rows.length-items.length};
}
