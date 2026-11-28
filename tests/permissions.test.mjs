import test from 'node:test';
import assert from 'node:assert/strict';
import {canReadCase,canReadDocument,canUploadDocument,canValidateTerm,canAssign} from '../src/permissions.mjs';
test('todos requieren pertenencia expresa al expediente',()=>{
 for(const role of ['abogado','auxiliar','secretaria']){
  assert.equal(canReadCase(role,false),false);
  assert.equal(canReadCase(role,true),true);
 }
});
test('secreto profesional solo abogados',()=>{
 assert.equal(canReadDocument('abogado','secreto_profesional'),true);
 assert.equal(canReadDocument('auxiliar','secreto_profesional',true),false);
 assert.equal(canReadDocument('secretaria','secreto_profesional'),false);
});
test('reservados solo abogados o auxiliares expresamente autorizados',()=>{
 assert.equal(canReadDocument('abogado','reservado'),true);
 assert.equal(canReadDocument('auxiliar','reservado'),false);
 assert.equal(canReadDocument('auxiliar','reservado',true),true);
 assert.equal(canReadDocument('secretaria','reservado',true),false);
});
test('secretaría solo sube y consulta documentos administrativos',()=>{
 assert.equal(canUploadDocument('secretaria','administrativo'),true);
 assert.equal(canUploadDocument('secretaria','trabajo'),false);
 assert.equal(canReadDocument('secretaria','trabajo'),false);
});
test('solo abogados validan términos y solo titulares asignan miembros',()=>{
 assert.equal(canValidateTerm('abogado'),true);
 for(const role of ['auxiliar','secretaria']){
  assert.equal(canValidateTerm(role),false);
  assert.equal(canAssign(role,true),false);
 }
 assert.equal(canAssign('abogado',false),false);
 assert.equal(canAssign('abogado',true),true);
});
