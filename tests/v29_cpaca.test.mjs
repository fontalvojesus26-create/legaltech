import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateTerm,normalizeTermInput,CPACA_RULE,CPACA_BASIS,CPACA_APPEAL_RULE,CPACA_APPEAL_BASIS,CPACA_APPEAL_MODE,TERM_CALENDAR} from '../src/term-calendar.mjs';
import {createRemoteClient} from '../src/remote-client.mjs';
const cpaca={rule_version:CPACA_RULE,calendar_version:TERM_CALENDAR,first_day:'2026-11-03',days:30,notification_mode:'art199_electronica',basis:CPACA_BASIS,title:'Traslado inicial ficticio',court:'Juzgado administrativo ficticio',trigger_note:'Constancia ficticia del primer día del traslado común',calendar_note:'Calendario ficticio de un despacho con vacancia colectiva',confirm_scope:true,confirm_calendar:true,closures:[]};
test('CPACA: el primer día se cuenta y el día hábil 30 es el 16 de diciembre',()=>{
 const r=calculateTerm(cpaca);assert.equal(r.first_day,'2026-11-03');assert.equal(r.steps[0].count,1);assert.equal(r.due_on,'2026-12-16');assert.equal(r.steps.at(-1).count,30);
 assert.equal(r.steps.find(s=>s.day==='2026-11-16').included,false);assert.equal(r.steps.find(s=>s.day==='2026-12-08').included,false);
});
test('CPACA: cruza vacancia y aplica cierres adicionales inclusivos sin contar dos veces',()=>{
 const r=calculateTerm({...cpaca,first_day:'2026-12-16',closures:[{from:'2027-01-12',to:'2027-01-13',reason:'Cierre ficticio del despacho',source:'https://www.ramajudicial.gov.co/ensayo'}]});
 assert.deepEqual(r.steps.filter(s=>s.included).slice(0,4).map(s=>s.day),['2026-12-16','2026-12-18','2027-01-14','2027-01-15']);assert.equal(r.steps.filter(s=>s.included).length,30);
});
test('CPACA: no sustituye un primer día inhábil por otro sin cotejo',()=>{
 for(const first_day of ['2026-11-02','2026-11-07','2026-12-21','2027-01-08'])assert.throws(()=>calculateTerm({...cpaca,first_day}),/hábil/);
 assert.throws(()=>calculateTerm({...cpaca,closures:[{from:cpaca.first_day,to:cpaca.first_day,reason:'Cierre ficticio',source:'https://www.ramajudicial.gov.co/ensayo'}]}),/hábil/);
});
test('CPACA: rechaza modificación de plazo, fundamento o modalidad',()=>{
 for(const change of [{days:29},{days:60},{notification_mode:'art200'},{basis:'Regla ajena'},{base_on:'2026-11-03'},{first_day:'2026-02-30'},{confirm_scope:false},{confirm_calendar:false},{trigger_note:''}])assert.throws(()=>normalizeTermInput({...cpaca,...change}));
});
test('CPACA: exige cobertura completa y nunca ofrece una fecha parcial',()=>assert.throws(()=>calculateTerm({...cpaca,first_day:'2028-12-18'}),/calendario/));
test('CPACA: la normalización conserva el primer día y es idempotente entre vista y guardado',()=>{
 const p=normalizeTermInput(cpaca);assert.equal(p.base_on,'2026-11-02');assert.equal(p.first_day,'2026-11-03');assert.deepEqual(normalizeTermInput(p),p);
});
test('CPACA remoto: la vista y el guardado requieren MFA y bloquean parámetros alterados antes de consultar',async()=>{
 let requests=0;const client=createRemoteClient({url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_test'},async()=>{requests++;throw Error('unexpected');});
 const case_id='99100000-0000-4000-8000-000000000001';await assert.rejects(client.termCalculation('preview',{case_id,params:cpaca}),/MFA/);
 await assert.rejects(client.termCalculation('preview',{case_id,params:{...cpaca,days:31}}),/30 días/);assert.equal(requests,0);
});

const appeal={...cpaca,rule_version:CPACA_APPEAL_RULE,basis:CPACA_APPEAL_BASIS,notification_mode:CPACA_APPEAL_MODE,days:10,title:'Apelación ficticia de sentencia'};
test('Apelación CPACA: diez días hábiles con primer día inclusivo y festivo excluido',()=>{
 const result=calculateTerm(appeal);
 assert.deepEqual(result.steps[0],{day:'2026-11-03',included:true,count:1,reasons:[]});
 assert.equal(result.steps.find(step=>step.day==='2026-11-16').included,false);
 assert.equal(result.due_on,'2026-11-17');
 assert.deepEqual(normalizeTermInput(normalizeTermInput(appeal)),normalizeTermInput(appeal));
});
test('Apelación CPACA: distingue la modalidad, plazo y fundamento de cada perfil',()=>{
 for(const change of [{days:30},{notification_mode:cpaca.notification_mode},{basis:cpaca.basis}])
  assert.throws(()=>normalizeTermInput({...appeal,...change}),/10 días/);
 assert.throws(()=>calculateTerm({...appeal,first_day:'2026-11-07'}),/hábil/);
});
