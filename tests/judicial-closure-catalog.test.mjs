import test from 'node:test';
import assert from 'node:assert/strict';
import {findJudicialClosureNotices as consult} from '../src/judicial-closure-catalog.mjs';

test('Soledad: el acto coincide solo con el despacho exacto y el intervalo inclusive',()=>{
 const from='2026-09-18',to=from;
 assert.deepEqual(consult({officeCode:'087584003004',from,to}).notices.map(x=>x.act),['CSJATA26-232']);
 assert.match(consult({officeCode:'087584003004',from,to}).notices[0].note,/desacato/);
 for(const officeCode of ['087584003002','080014003004',null])assert.deepEqual(consult({officeCode,from,to}).notices,[]);
 assert.deepEqual(consult({officeCode:'087584003004',from:'2026-09-19',to:'2026-09-20'}).notices,[]);
});
test('Barranquilla: mesa física no implica suspensión ni cubre los días entre dos cierres',()=>{
 const officeCode='080013333004';
 for(const from of ['2026-09-18','2026-09-21']){
  const {notices}=consult({officeCode,from,to:from});
  assert.equal(notices.length,1);
  assert.equal(notices[0].effect,'cierre_fisico_sin_suspension');
 }
 assert.deepEqual(consult({officeCode,from:'2026-09-19',to:'2026-09-20'}).notices,[]);
});
test('el aviso nacional conserva excepciones y no modifica términos ni asume cobertura',()=>{
 for(const officeCode of ['080013333004','087584003004',null]){
  const result=consult({officeCode,from:'2026-11-12',to:'2026-11-13'});
  assert.equal(result.coverage,'parcial');
  assert.equal(result.requiresLegalReview,true);
  assert.equal(result.notices[0].act,'PCSJA26-12615');
  assert.match(result.notices[0].note,/medida provisional/);
  assert.equal(result.due_on,undefined);
 }
 assert.deepEqual(consult({from:'2026-11-16',to:'2026-11-16'}).notices.map(n=>n.act),['PCSJA26-12615']);
 assert.deepEqual(consult({from:'2026-11-17',to:'2026-11-17'}).notices.map(n=>[n.act,n.effect]),[['PCSJA26-12616','terminacion_de_suspension']]);
 assert.equal(consult({from:'2026-11-18',to:'2026-11-18'}).notices.length,0);
 assert.equal(consult({from:'2026-11-18',to:'2026-11-18'}).requiresLegalReview,true);
});
test('rechaza entradas ambiguas y no expone el catálogo a mutación desde la consulta',()=>{
 assert.throws(()=>consult({officeCode:'Soledad',from:'2026-09-15',to:'2026-09-18'}),/código oficial/);
 assert.throws(()=>consult({from:'2026-02-30',to:'2026-03-01'}),/intervalo válido/);
 assert.throws(()=>consult({from:'2026-09-18',to:'2026-09-15'}),/intervalo válido/);
 const opts={officeCode:'087584003004',from:'2026-09-15',to:'2026-09-18'};
 consult(opts).notices[0].act='modificado';
 assert.equal(consult(opts).notices[0].act,'CSJATA26-232');
});

test('el portal instala una consulta separada, con módulo servido y sin escritura',async()=>{
 const {readFile}=await import('node:fs/promises');
 const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
 const [html,client,build,server]=await Promise.all(['public/supabase.html','public/term-ui.js','scripts/build-portal.mjs','src/portal-server.mjs'].map(read));
 assert.match(html,/id="tc-notices-form"/);
 assert.match(html,/id="tc-notices-result" aria-live="polite"/);
 assert.match(html,/No se modifica el cálculo ni se incorporan cierres automáticamente/);
 const block=client.slice(client.indexOf('noticesForm.onsubmit='),client.indexOf('function clearInputs()'));
 assert.match(block,/if\(!canUse\(\)\)return/);
 assert.match(block,/findJudicialClosureNotices/);
 assert.doesNotMatch(block,/\b(?:fetch|call|storage|normalizeTermInput|addClosure)\b/);
 for(const text of [client,build,server])assert.ok(text.includes('judicial-closure-catalog.mjs'));
});
