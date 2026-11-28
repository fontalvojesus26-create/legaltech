import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from '../src/db.mjs';
import { mkdtempSync,readFileSync,rmSync,mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const here=fileURLToPath(new URL('../',import.meta.url));
test('v0.3 -> v0.5: migración incremental e idempotente sobre la base v0.1',()=>{
 const temp=mkdtempSync(path.join(tmpdir(),'lt777-migration-'));
 try{
  mkdirSync(temp,{recursive:true});const location=path.join(temp,'legaltech-demo.sqlite');let db=new DatabaseSync(location);
  db.exec(readFileSync(path.join(here,'db','000_sqlite_demo.sql'),'utf8'));
  db.prepare('INSERT INTO users(id,name,email,role,password_salt,password_hash) VALUES(?,?,?,?,?,?)').run('u-v01','Persona ficticia','ficticio@example.test','abogado','sal','hash');db.close();
  const result=spawnSync(process.execPath,[path.join(here,'src/migrate.mjs')],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp}});
  assert.equal(result.status,0,result.stderr);db=new DatabaseSync(location);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,6);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='case_events'").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='legal_sources_fts'").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='privacy_records'").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='supabase_sync_log'").get().n,1);
  db.close();const again=spawnSync(process.execPath,[path.join(here,'src/migrate.mjs')],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp}});
  assert.equal(again.status,0,again.stderr);db=new DatabaseSync(location);assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n,1);db.close();
 }finally{rmSync(temp,{recursive:true,force:true});}
});

test('v0.3 -> v0.5: actualización directa de v0.2 preserva referencias y crea biblioteca vacía',()=>{
 const temp=mkdtempSync(path.join(tmpdir(),'lt777-from-v02-'));
 try{
  const location=path.join(temp,'legaltech-demo.sqlite');let db=new DatabaseSync(location);
  db.exec(readFileSync(path.join(here,'db','000_sqlite_demo.sql'),'utf8'));
  db.exec(readFileSync(path.join(here,'db','003_sqlite_workflow.sql'),'utf8'));
  db.exec(readFileSync(path.join(here,'db','004_sqlite_intake.sql'),'utf8'));
  db.exec('PRAGMA user_version=3');
  db.prepare('INSERT INTO users(id,name,email,role,password_salt,password_hash) VALUES(?,?,?,?,?,?)').run('u-v02','Abogado ficticio','demo@example.test','abogado','sal','hash');
  db.close();
  const env={...process.env,LEGALTECH_DATA_DIR:temp};
  const migrated=spawnSync(process.execPath,[path.join(here,'src/migrate.mjs')],{cwd:here,encoding:'utf8',env});
  assert.equal(migrated.status,0,migrated.stderr);
  db=new DatabaseSync(location);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,6);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM legal_sources').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM legal_passages').get().n,0);
  db.close();
 }finally{rmSync(temp,{recursive:true,force:true});}
});

test('v0.4 -> v0.5: actualización desde v0.3 y v0.4 preserva biblioteca, taller documental y añade tablas Supabase',()=>{
 const temp=mkdtempSync(path.join(tmpdir(),'lt777-from-v03-'));
 try{
  const location=path.join(temp,'legaltech-demo.sqlite');let db=new DatabaseSync(location);
  for(const file of ['000_sqlite_demo.sql','003_sqlite_workflow.sql','004_sqlite_intake.sql','005_sqlite_legal_library.sql','006_sqlite_document_analysis.sql']){
    db.exec(readFileSync(path.join(here,'db',file),'utf8'));
  }
  db.exec('PRAGMA user_version=5');
  db.prepare('INSERT INTO users(id,name,email,role,password_salt,password_hash) VALUES(?,?,?,?,?,?)').run('test-u','Abogado ficticio','example@demo.local','abogado','salt','hash');
  db.prepare(`INSERT INTO legal_sources(id,kind,authority,title,identifier,topics,summary,official_url,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`).run('test-source','sentencia','corte_constitucional','Registro de prueba','T-DEMO','control','Contenido ficticio','https://www.corteconstitucional.gov.co/relatoria/','test-u');
  db.close();
  const r=spawnSync(process.execPath,[path.join(here,'src/migrate.mjs')],{cwd:here,encoding:'utf8',env:{...process.env,LEGALTECH_DATA_DIR:temp}});
  assert.equal(r.status,0,r.stderr);
  db=new DatabaseSync(location);assert.equal(db.prepare('PRAGMA user_version').get().user_version,6);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM legal_sources').get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='analysis_drafts'").get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='firms'").get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='privacy_records'").get().n,1);
  db.close();
 }finally{rmSync(temp,{recursive:true,force:true});}
});
