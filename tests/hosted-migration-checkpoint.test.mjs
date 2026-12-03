import test from 'node:test';
import assert from 'node:assert/strict';
import { migrationCheckpoint } from '../tools/qa/hosted-migration-checkpoint.mjs';
import { productionProjectRef } from '../src/portal-target.mjs';

const ref='abcdefghijklmnopqrst';
const input={ref,metadata:{target:ref,commit:'a'.repeat(40),purpose:'synthetic-only-hosted-pilot'},
 names:Array.from({length:52},(_,i)=>String(i+1).padStart(14,'0')+'_qa.sql'),
 ledger:{migrations:[
  {version:'20261203203206',name:'legaltech_qa_baseline_01_02'},
  {version:'20261203203232',name:'legaltech_qa_baseline_03_19'},
  {version:'20261203203252',name:'legaltech_qa_baseline_20_21'}
 ]}};
test('returns the exact continuation without running anything', () => {
 const result=migrationCheckpoint(input);
 assert.equal(result.appliedChanges,21);
 assert.equal(result.totalChanges,52);
 assert.equal(result.next.name,'legaltech_qa_baseline_22_23');
 assert.deepEqual(result.next.files,input.names.slice(21,23));
 assert.equal(result.executed,false);
});
test('stops on wrong target, missing history entries and inconsistent timestamps', () => {
 assert.throws(()=>migrationCheckpoint({...input,ref:productionProjectRef}),/proyecto aislado/);
 assert.throws(()=>migrationCheckpoint({...input,metadata:{...input.metadata,target:'zyxwvutsrqponmlkjihg'}}),/proyecto aislado/);
 assert.throws(()=>migrationCheckpoint({...input,ledger:{migrations:input.ledger.migrations.slice(1)}}),/prefijo/);
 const rows=structuredClone(input.ledger.migrations);
 rows[2].version=rows[1].version;
 assert.throws(()=>migrationCheckpoint({...input,ledger:{migrations:rows}}),/prefijo/);
 assert.throws(()=>migrationCheckpoint({...input,names:input.names.slice(1)}),/Inventario/);
});
