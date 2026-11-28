import fs from 'node:fs';
import { db } from './db.mjs';
export function applyMigrations(){
  db.exec(fs.readFileSync(new URL('../db/000_sqlite_demo.sql',import.meta.url),'utf8'));
  const version=db.prepare('PRAGMA user_version').get().user_version;
  if(version<2){
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec(fs.readFileSync(new URL('../db/003_sqlite_workflow.sql',import.meta.url),'utf8'));
      db.exec('PRAGMA user_version=2');
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(db.prepare('PRAGMA user_version').get().user_version<3){
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec(fs.readFileSync(new URL('../db/004_sqlite_intake.sql',import.meta.url),'utf8'));
      db.exec('PRAGMA user_version=3');db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(db.prepare('PRAGMA user_version').get().user_version<4){
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec(fs.readFileSync(new URL('../db/005_sqlite_legal_library.sql',import.meta.url),'utf8'));
      db.exec('PRAGMA user_version=4');db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(db.prepare('PRAGMA user_version').get().user_version<5){
    db.exec('BEGIN IMMEDIATE');
    try{db.exec(fs.readFileSync(new URL('../db/006_sqlite_document_analysis.sql',import.meta.url),'utf8'));
      db.exec('PRAGMA user_version=5');db.exec('COMMIT');}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(db.prepare('PRAGMA user_version').get().user_version<6){
    db.exec('BEGIN IMMEDIATE');
    try{db.exec(fs.readFileSync(new URL('../db/007_sqlite_supabase_bridge.sql',import.meta.url),'utf8'));
      db.exec('PRAGMA user_version=6');db.exec('COMMIT');}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(db.prepare('PRAGMA user_version').get().user_version!==6)throw Error('Versión desconocida de base de datos');
}
