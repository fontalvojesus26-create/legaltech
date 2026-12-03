import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyHostedRoleEvidence } from '../tools/qa/verify-hosted-role-evidence.mjs';
import { productionProjectRef } from '../src/portal-target.mjs';

const fixture = JSON.parse(await readFile(new URL('../tools/qa/fixtures/hosted-role-evidence-sample.json',import.meta.url),'utf8'));
const check = data => verifyHostedRoleEvidence(data,fixture.ref,fixture.commit);
test('accepts only the expected fictional positive and negative controls', () => {
 assert.deepEqual(check(fixture),{synthetic:true,profiles:5,reportedRolesMatch:true,failures:[],verifiedByProvider:false});
 for (const [role,key,value] of [
    ['titular','beforeWorkspace',['A-ENSAYO']], ['auxiliar','afterCases',['A-ENSAYO']],
    ['secretaria','documents',['reservado']], ['otra_firma','cases',[]],
    ['titular','downloadHashesMatch',false], ['no_asignado','downloadHashesMatch',true]
 ]) {
    const data=structuredClone(fixture); data.roles[role][key]=value;
    assert.equal(check(data).reportedRolesMatch,false);
 }
});
test('refuses other environments, versions, incomplete roles and excessive fields', () => {
 assert.throws(()=>verifyHostedRoleEvidence(fixture,productionProjectRef,fixture.commit),/no corresponde/);
 assert.throws(()=>verifyHostedRoleEvidence(fixture,fixture.ref,'b'.repeat(40)),/no corresponde/);
 const data=structuredClone(fixture); data.roles.auxiliar.access_token='ficticio'; // Never emit evidence fields
 assert.equal(check(data).reportedRolesMatch,false);
 delete data.roles.no_asignado;
 assert.throws(()=>check(data),/cinco perfiles/);
});
