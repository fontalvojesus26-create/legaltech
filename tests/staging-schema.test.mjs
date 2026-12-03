import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareStagingSchema,adaptMigration} from '../tools/qa/staging-schema.mjs';

test('el esquema de ensayo excluye aprovisionamiento piloto, tareas remotas y retiro histórico, sin perder controles',async()=>{
  const steps=await prepareStagingSchema();
  assert.equal(steps.length,45);
  assert.equal(steps.filter(s=>s.adapted).length,4);
  const get=prefix=>steps.find(s=>s.name.startsWith(prefix)).sql;
  assert.doesNotMatch(get('20261030011202'),/INSERT INTO public\.lt6_firms\(id,name\) VALUES/);
  assert.match(get('20261102152113'),/Sincronización deshabilitada en el entorno de pruebas/);
  assert.doesNotMatch(get('20261102152113'),/cron\.schedule|net\.http_post|vault\.create_secret/);
  assert.doesNotMatch(get('20261105141756'),/DECLARE fixture record/);
  assert.match(get('20261105141756'),/CREATE POLICY lt45_active_case/);
  assert.throws(()=>adaptMigration('20991231000000_test.sql','SELECT net.http_post();'),/Dependencia de red/);
});
