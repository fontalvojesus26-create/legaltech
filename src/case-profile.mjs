export const PARTY_ROLES={demandante:'Demandante',demandado:'Demandado',accionante:'Accionante',accionado:'Accionado',victima:'Víctima',imputado:'Imputado',acusado:'Acusado',tercero:'Tercero',otro:'Otro papel'};
export const AMOUNT_STATES={no_registrada:'Sin registrar',determinada:'Cuantía determinada',indeterminada:'Cuantía indeterminada',sin_cuantia:'Proceso sin cuantía'};
export const PROFILE_CURRENCIES=['COP','USD','EUR','MXN'];
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const keys=(value,allowed)=>Object.keys(value).every(key=>allowed.includes(key));
export function normalizeCaseProfile(value){
 if(!plain(value)||!keys(value,['parties','amount_status','amount','currency'])||!Array.isArray(value.parties)||value.parties.length>40)throw Error('Formato de ficha inválido; máximo 40 partes.');
 const seen=new Set(),parties=value.parties.map(p=>{
  if(!plain(p)||!keys(p,['name','role','role_note'])||typeof p.name!=='string'||p.name.trim().length<2||p.name.trim().length>250
   ||!Object.hasOwn(PARTY_ROLES,p.role)||typeof p.role_note!=='string'||p.role_note.trim().length>120||p.role==='otro'&&p.role_note.trim().length<2)throw Error('Completa el nombre exacto y el papel de cada parte.');
  const row={name:p.name.trim(),role:p.role,role_note:p.role_note.trim()},key=JSON.stringify(row);
  if(seen.has(key))throw Error('La misma parte y papel aparecen repetidos.');seen.add(key);return row;
 });
 if(!Object.hasOwn(AMOUNT_STATES,value.amount_status))throw Error('Selecciona el estado de la cuantía.');
 let amount=null,currency=null;
 if(value.amount_status==='determinada'){
  if(typeof value.amount!=='string'||!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(value.amount)||!PROFILE_CURRENCIES.includes(value.currency))throw Error('Indica el importe sin separadores de miles, con punto decimal y hasta dos decimales, y su moneda.');
  const [whole,fraction='']=value.amount.split('.');amount=whole+'.'+fraction.padEnd(2,'0');currency=value.currency;
 }else if(value.amount!==null||value.currency!==null)throw Error('Este estado de cuantía no admite importe ni moneda.');
 return{parties,amount_status:value.amount_status,amount,currency};
}
