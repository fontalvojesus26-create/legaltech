import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import { applyMigrations } from './schema.mjs';
import { db, one, run, transaction } from './db.mjs';
if (process.env.DEMO_SEED !== '1') { console.error('Para generar usuarios ficticios: DEMO_SEED=1 npm run seed'); process.exit(1); }
applyMigrations();
if (one('SELECT COUNT(*) AS c FROM users').c) { console.error('La base ya tiene usuarios. No se modifica.'); process.exit(1); }
const passwords=[];
transaction(()=>{
 const roles=[['Abogada demostración','abogado','abogado@demo.local'],['Auxiliar demostración','auxiliar','auxiliar@demo.local'],['Secretaría demostración','secretaria','secretaria@demo.local']];
 const ids=[];
 for (const [name,role,email] of roles) {
  const id=randomUUID(), password=randomBytes(18).toString('base64url'), salt=randomBytes(16).toString('hex');
  const hash=scryptSync(password,salt,64).toString('hex');
  run('INSERT INTO users(id,name,email,role,password_salt,password_hash) VALUES(?,?,?,?,?,?)',id,name,email,role,salt,hash);
  ids.push(id); passwords.push({role,email,password});
 }
 const clientId=randomUUID(), caseId=randomUUID();
 run('INSERT INTO clients(id,name,created_by,privacy_basis) VALUES(?,?,?,?)',clientId,'Persona ficticia de prueba',ids[0],'pendiente');
 run('INSERT INTO cases(id,code,title,specialty,case_number,client_id,owner_id) VALUES(?,?,?,?,?,?,?)',caseId,'EXP-DEMO-001','Proceso disciplinario ficticio','disciplinario','RADICADO-DEMO',clientId,ids[0]);
 for(const id of ids)run('INSERT INTO case_members(case_id,user_id,reserved_access,assigned_by) VALUES(?,?,0,?)',caseId,id,ids[0]);
 run('INSERT INTO deadlines(id,case_id,title,due_date,source_note,created_by) VALUES(?,?,?,?,?,?)',randomUUID(),caseId,'Verificar término de prueba (ficticio)','2026-11-09','Fecha ingresada manualmente; NO validada',ids[0]);
});
console.log('\nCREDENCIALES FICTICIAS (solo aparecen en esta consola; conserve de forma segura):');
for(const item of passwords)console.log(`${item.role}: ${item.email} / ${item.password}`);
console.log('Inicie la app en http://127.0.0.1:7777; nunca registre datos reales en esta demo.');
