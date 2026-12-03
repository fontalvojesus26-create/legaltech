import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { projectOrigin, productionProjectRef } from '../../src/portal-target.mjs';

const classes = ['administrativo','reservado','secreto_profesional','trabajo'];
const scenarios = {
  titular: { cases:['A-ENSAYO'], documents:classes, afterCases:['A-ENSAYO'], afterDocuments:classes },
  auxiliar: { cases:['A-ENSAYO'], documents:['administrativo','trabajo'], afterCases:[], afterDocuments:[] },
  secretaria: { cases:['A-ENSAYO'], documents:['administrativo'], afterCases:['A-ENSAYO'], afterDocuments:['administrativo'] },
  no_asignado: { cases:[], documents:[], afterCases:[], afterDocuments:[] },
  otra_firma: { cases:['B-ENSAYO'], documents:['administrativo'], afterCases:['B-ENSAYO'], afterDocuments:['administrativo'] },
};
const keys = (obj, list) => obj !== null && typeof obj === 'object' && !Array.isArray(obj) &&
 Object.keys(obj).length === list.length && list.every(k=>Object.hasOwn(obj,k));
const same = (values, expected) => Array.isArray(values) && values.length === expected.length &&
 values.every(v=>typeof v === 'string') && [...values].sort().every((v,i)=>v === expected[i]);

export function verifyHostedRoleEvidence(run, expectedRef, expectedCommit) {
 projectOrigin(expectedRef);
 if (expectedRef === productionProjectRef || typeof expectedCommit !== 'string' ||
   !/^[a-f0-9]{40}$/.test(expectedCommit) || !keys(run,['schema','synthetic','ref','commit','roles']) ||
   run.schema !== 1 || run.synthetic !== true || run.ref !== expectedRef || run.commit !== expectedCommit)
   throw Error('Referencia, versión o alcance del ensayo no corresponde');
 if (!keys(run.roles,Object.keys(scenarios))) throw Error('Deben constar los cinco perfiles');
 const failures = [];
 for (const [role,expected] of Object.entries(scenarios)) {
   const actual=run.roles[role];
   if (!keys(actual,['beforeSecondFactor','beforeWorkspace','cases','documents','downloadHashesMatch','afterCases','afterDocuments'])) {
     failures.push(role+': evidencia incompleta'); continue;
   }
   for (const field of ['beforeSecondFactor','beforeWorkspace']) if(!same(actual[field],[])) failures.push(role+': '+field);
   for (const field of ['cases','documents','afterCases','afterDocuments'])
     if(!same(actual[field],expected[field])) failures.push(role+': '+field);
   const expectedHashes = expected.documents.length ? true : null;
   if(actual.downloadHashesMatch !== expectedHashes) failures.push(role+': descarga');
 }
 return {synthetic:true,profiles:5,reportedRolesMatch:failures.length===0,failures,verifiedByProvider:false};
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
 try {
   if (process.argv.length !== 5) throw Error('Uso: node tools/qa/verify-hosted-role-evidence.mjs <evidencia.json> <ref-qa> <commit>');
   const [file,ref,commit]=process.argv.slice(2);
   const data=JSON.parse(await readFile(file,'utf8'));
   const result=verifyHostedRoleEvidence(data,ref,commit);
   console.log(JSON.stringify(result,null,2));
   if(!result.reportedRolesMatch) process.exitCode=1;
 } catch {
   console.error('No se pudo validar la evidencia del ensayo. No se acredita la ronda.');
   process.exitCode=1;
 }
}
