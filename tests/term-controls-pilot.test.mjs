import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateTerm,nationalHolidays} from '../src/term-calendar.mjs';
import {manualTermControls} from '../tools/qa/fixtures/manual-term-controls.mjs';

for(const control of manualTermControls)test(control.id+' coincide día a día con la matriz manual',()=>{
 const result=calculateTerm(control.params);
 const counted=result.steps.filter(step=>step.included);
 assert.deepEqual(counted.map(step=>step.day),control.counted);
 assert.deepEqual(counted.map(step=>step.count),Array.from({length:control.params.days},(_,i)=>i+1));
 assert.deepEqual(result.steps.filter(step=>step.reasons.some(r=>r.kind==='festivo')).map(step=>step.day),control.holidays);
 assert.equal(result.due_on,control.counted.at(-1));
});

test('Ley 2578: se excluye el lunes de descanso, no el aniversario si cae entre semana o domingo',()=>{
 for(const [year,day] of [[2026,'2026-07-13'],[2027,'2027-07-12'],[2028,'2028-07-10']]){
  const holidays=nationalHolidays(year).filter(x=>x.label.includes('Chiquinquirá'));
  assert.deepEqual(holidays.map(x=>x.day),[day]);
  assert.match(holidays[0].source,/2578/);
 }
 for(const control of manualTermControls.filter(x=>x.specialty==='administrativo')){
  assert.throws(()=>calculateTerm({...control.params,first_day:'2026-07-13'}),/primer día cotejado debe ser hábil/);
 }
 assert.throws(()=>calculateTerm({...manualTermControls[0].params,calendar_version:'co-judicial-2026-2028-v1'}),/calendario/);
});
