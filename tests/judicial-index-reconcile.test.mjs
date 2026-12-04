import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileJudicialIndex as reconcile} from '../src/judicial-index-reconcile.mjs';
const cc='https://www.corteconstitucional.gov.co/relatoria';
const indexed={sentencia:'C-037/00',sentencia_tipo:'C',fecha_sentencia:'2000-01-26T00:00:00.000'};
const precedent={id:'C-37/2000',date:'2000-01-26',url:cc+'/2000/C-037-00.htm'};
const a={id:'T-358/26',date:'2026-11-03',url:cc+'/2026/T-358-26.htm'};
const b={id:'T-362/26',date:'2026-11-09',url:cc+'/2026/T-362-26.htm'};
test('reconcilia identificadores sin cambiar el día y registra dos faltantes de la Relatoría',()=>{
 const {records,rejected}=reconcile([indexed],[precedent,a,b]);
 assert.deepEqual(rejected,[]);
 assert.deepEqual(records.map(r=>[r.id,r.status,r.date]),[
  ['C-037/2000','both','2000-01-26'],['T-358/2026','relatoria_only','2026-11-03'],['T-362/2026','relatoria_only','2026-11-09']]);
 assert.deepEqual(records[0].sources,['datos_abiertos','relatoria']);
 assert.equal(records[0].authority,'Corte Constitucional de Colombia');
 assert.equal(records[0].officialUrl,precedent.url);
});
test('registra duplicados, conserva desacuerdos y no cita una fila de índice como texto',()=>{
 const {records:[r]}=reconcile([indexed,{...indexed,sala:'Sala Plena'}],[{...precedent,date:'2000-01-27',sala:'Sala de Revisión'}]);
 assert.equal(r.status,'conflict');
 assert.deepEqual(r.duplicateSources,['datos_abiertos']);
 assert.deepEqual(r.conflicts,['fecha','sala']);
 assert.deepEqual(r.dateCandidates,['2000-01-26','2000-01-27']);
 assert.equal(r.officialUrl,null);
 const [only]=reconcile([indexed],[]).records;
 assert.equal(only.status,'index_only'); assert.equal(only.officialUrl,null);
});
test('rechaza tipos, rangos, fechas, URL parecidas y referencias equivocadas',()=>{
 const {records,rejected}=reconcile([{...indexed,sentencia_tipo:'SU'},{...indexed,fecha_sentencia:'2000-02-31'},{...indexed,fecha_sentencia:'2000-01-26T23:30:00Z'},{...indexed,sentencia:'C-037/99'}],
 [{...precedent,url:'https://www.corteconstitucional.gov.co.example.invalid/relatoria/2000/C-037-00.htm'},{...precedent,url:cc+'/2000/C-038-00.htm'}]);
 assert.equal(records.length,0);assert.equal(rejected.length,6);
});
