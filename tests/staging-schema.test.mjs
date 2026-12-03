import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareStagingSchema,adaptMigration} from '../tools/qa/staging-schema.mjs';

test('el esquema de ensayo excluye aprovisionamiento piloto, tareas remotas y retiro histórico, sin perder controles',async()=>{
  const steps=await prepareStagingSchema();
  assert.equal(steps.length,51);
  assert.equal(steps.filter(s=>s.adapted).length,4);
  const get=prefix=>steps.find(s=>s.name.startsWith(prefix)).sql;
  assert.doesNotMatch(get('20261030011202'),/INSERT INTO public\.lt6_firms\(id,name\) VALUES/);
  assert.match(get('20261102152113'),/Sincronización deshabilitada en el entorno de pruebas/);
  assert.doesNotMatch(get('20261102152113'),/cron\.schedule|net\.http_post|vault\.create_secret/);
  assert.doesNotMatch(get('20261105141756'),/DECLARE fixture record/);
  assert.match(get('20261105141756'),/CREATE POLICY lt45_active_case/);
  assert.throws(()=>adaptMigration('20991231000000_test.sql','SELECT net.http_post();'),/Dependencia de red/);
});

test('el proyecto local se prepara en un directorio nuevo sin versión enlazada, claves ni datos de la firma',async()=>{
  const {createNativeWorkspace}=await import('../tools/qa/create-native-workdir.mjs');
  const {readFile,readdir,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const workspace=await createNativeWorkspace();
  try{
    assert.deepEqual(await readdir(workspace),['supabase']);
    const files=await readdir(join(workspace,'supabase'));
    assert.deepEqual(files.sort(),['config.toml','migrations']);
    const config=await readFile(join(workspace,'supabase','config.toml'),'utf8');
    assert.match(config,/project_id = "legaltech-qa-native"/);
    assert.match(config,/enable_signup = false/);
    assert.match(config,/\[db.seed\]\nenabled = false/);
    assert.doesNotMatch(config,/wwiyzwsgtwctuyxgjyjj|jwt_secret|service_role/);
    assert.equal((await readdir(join(workspace,'supabase','migrations'))).length,51);
  }finally{
    await rm(workspace,{recursive:true,force:true});
  }
});
