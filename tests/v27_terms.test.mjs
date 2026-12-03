import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {easterDay,nationalHolidays,judicialCalendar,calculateTerm,normalizeTermInput,TERM_RULE,TERM_CALENDAR}from '../src/term-calendar.mjs';
import {createRemoteClient}from '../src/remote-client.mjs';
const id='98000000-0000-4000-8000-000000000001';
export const params={rule_version:TERM_RULE,calendar_version:TERM_CALENDAR,title:'Plazo ficticio de ensayo',court:'Juzgado civil ficticio',base_on:'2026-11-03',days:5,basis:'Fundamento ficticio para el plazo',trigger_note:'Fecha base de ensayo, sin actuación real',calendar_note:'Calendario de ensayo con horario cotejado',confirm_scope:true,confirm_calendar:true,closures:[]};
test('términos: Pascua y festivos móviles coinciden con fechas de control 2026–2028',()=>{
 assert.equal(easterDay(2026),'2026-04-05');assert.equal(easterDay(2027),'2027-03-28');assert.equal(easterDay(2028),'2028-04-16');
 const rows=nationalHolidays(2026);assert.equal(rows.length,19);for(const [name,day]of [['Reyes Magos','2026-01-12'],['San José','2026-03-23'],['Ascensión','2026-05-18'],['Corpus Christi','2026-06-08'],['Sagrado Corazón','2026-06-15'],['Todos los Santos','2026-11-02'],['Independencia de Cartagena','2026-11-16']])assert.equal(rows.find(r=>r.label===name).day,day);
});
test('términos: empieza al día siguiente y cuenta una sola vez cada día hábil',()=>{
 const r=calculateTerm(params);assert.equal(r.steps[0].day,'2026-11-04');assert.equal(r.due_on,'2026-11-10');assert.equal(r.steps.filter(s=>s.included).length,5);assert.deepEqual(r.steps.filter(s=>s.included).map(s=>s.count),[1,2,3,4,5]);
});
test('términos: excluye lunes festivo trasladado y fines de semana',()=>{
 const r=calculateTerm({...params,base_on:'2026-10-30',days:1});assert.equal(r.due_on,'2026-11-03');assert.equal(r.steps.find(s=>s.day==='2026-11-02').included,false);assert.equal(r.steps.find(s=>s.day==='2026-11-02').reasons[0].label,'Todos los Santos');
});
test('términos: Semana Santa excluye también lunes, martes y miércoles',()=>{
 const r=calculateTerm({...params,base_on:'2026-03-27',days:1});assert.equal(r.due_on,'2026-04-06');for(const d of ['2026-03-30','2026-03-31','2026-04-01'])assert.equal(r.steps.find(s=>s.day===d).reasons[0].kind,'vacancia');
});
test('términos: vacancia entre años, festivo de Reyes y día cívico de la Rama Judicial',()=>{
 assert.equal(calculateTerm({...params,base_on:'2026-12-16',days:1}).due_on,'2026-12-18');
 assert.equal(calculateTerm({...params,base_on:'2026-12-18',days:1}).due_on,'2027-01-12');
});
test('términos: cierres inclusivos y superpuestos no descuentan dos veces un día',()=>{
 const closure={from:'2026-11-04',to:'2026-11-05',reason:'Acuerdo de cierre ficticio',source:'https://www.ramajudicial.gov.co/cierre-ficticio'};
 const r=calculateTerm({...params,days:1,closures:[closure,closure]});assert.equal(r.due_on,'2026-11-06');assert.equal(r.steps[0].count,0);assert.equal(r.steps[0].reasons.length,2);
});
test('términos: festivo y cierre coincidentes conservan ambos motivos y se excluye el día una vez',()=>{
 const r=calculateTerm({...params,base_on:'2026-10-30',days:1,closures:[{from:'2026-11-02',to:'2026-11-02',reason:'Cierre ficticio coincidente',source:'https://www.ramajudicial.gov.co/ensayo'}]});assert.equal(r.due_on,'2026-11-03');assert.equal(r.steps.find(s=>s.day==='2026-11-02').reasons.length,2);
});
test('términos: rechaza fechas inexistentes, perfil obsoleto, falta de consentimiento y cantidades inválidas',()=>{
 for(const change of [{base_on:'2026-02-30'},{base_on:'2029-01-01'},{days:0},{days:181},{days:1.5},{confirm_scope:null},{confirm_calendar:false},{rule_version:'penal'},{basis:'x'.repeat(501)}])assert.throws(()=>normalizeTermInput({...params,...change}));
});
test('términos: rechaza cierres invertidos, enlaces ajenos, javascript y períodos sin motivo',()=>{
 const c={from:'2026-11-04',to:'2026-11-05',reason:'Cierre de ensayo',source:'https://www.ramajudicial.gov.co/ensayo'};
 for(const change of [{from:'2026-11-06'},{source:'javascript:alert(1)'},{source:'https://ramajudicial.gov.co.evil.example/'},{source:'http://www.ramajudicial.gov.co/'},{reason:''},{source:'https://user:pass@www.ramajudicial.gov.co/'}])assert.throws(()=>normalizeTermInput({...params,closures:[{...c,...change}]}));
});
test('términos: el calendario no se prolonga silenciosamente fuera de su cobertura',()=>{assert.throws(()=>calculateTerm({...params,base_on:'2028-12-30',days:1}),/calendario/);assert.throws(()=>easterDay(2029),/2026 a 2028/);assert.equal(judicialCalendar().length,150);});
test('términos remotos: sin MFA no calcula, guarda, lista ni aprueba; no acepta aprobaciones implícitas',async()=>{
 const calls=[],client=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async(...args)=>{calls.push(args);throw Error('Unexpected request');});
 await assert.rejects(client.termCalculation('preview',{case_id:id,params}),/MFA/);
 await assert.rejects(client.termCalculation('save',{case_id:id,request_id:id,params,fingerprint:'a'.repeat(64)}),/MFA/);
 await assert.rejects(client.termCalculation('list',{case_id:id}),/MFA/);
 await assert.rejects(client.termCalculation('approve',{proposal_id:id,revision:1,fingerprint:'a'.repeat(64),note:'Constancia de ensayo',confirm_review:true}),/MFA/);
 await assert.rejects(client.termCalculation('approve',{proposal_id:id,revision:1,fingerprint:'a'.repeat(64),note:'Constancia de ensayo',confirm_review:false}),/Confirma/);assert.equal(calls.length,0);
});
test('términos: interfaz exige cálculo fresco y distingue guardar de aprobar',()=>{
 const ui=fs.readFileSync(new URL('../public/term-ui.js',import.meta.url),'utf8');assert.match(ui,/addEventListener\('input',clearPreview\)/);assert.match(ui,/Guardar propuesta para revisión/);assert.match(ui,/Aprobar e incorporar a la agenda/);assert.ok(!/innerHTML|localStorage|sessionStorage|eval\(/.test(ui));
});
