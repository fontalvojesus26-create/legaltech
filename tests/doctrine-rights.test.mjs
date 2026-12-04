import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateDoctrineRights as evaluate} from '../src/doctrine-rights.mjs';
const doc={kind:'public_doctrine',editionId:'edition-synthetic-1',sourceUrl:'https://publisher.example/text.pdf',textSha256:'1'.repeat(64)};
const today='2026-12-04';
const grant=purpose=>({purpose,authorization:'expressly_permitted',commercialUse:true,obligationsSatisfied:true,evidenceLocator:'Synthetic license §2'});
const approval=()=>({status:'approved',reviewerRef:'reviewer',editionId:doc.editionId,sourceUrl:doc.sourceUrl,
 textSha256:doc.textSha256,rightsHolderRef:'holder',licenseRef:'license',licenseEvidenceSha256:'2'.repeat(64),
 reviewedOn:'2026-12-01',validThrough:'2026-12-31',grants:{search:grant('full_text_search'),training:grant('model_training')}});
function blocked(review,reason,target=doc,day=today){
 assert.deepEqual(evaluate(target,review,day),{search:{allowed:false,reason},training:{allowed:false,reason}});
}
test('una URL pública, una etiqueta o un permiso revocado no admiten texto',()=>{
 blocked(null,'review_required');blocked({licenseRef:'open-access'},'review_required');
 blocked({...approval(),licenseEvidenceSha256:''},'review_required');
 blocked({...approval(),status:'revoked'},'review_required');
});
test('la constancia debe corresponder a la edición, fuente y huella exactas',()=>{
 for(const changes of [{editionId:'other'},{textSha256:'3'.repeat(64)},{sourceUrl:'https://publisher.example/other.pdf'}])
  blocked({...approval(),...changes},'review_scope_mismatch');
 blocked(approval(),'document_not_in_scope',{...doc,kind:'private_case'});
 blocked(approval(),'document_not_in_scope',{...doc,sourceUrl:'https://u:p@publisher.example/text.pdf'});
});
test('la búsqueda y el entrenamiento se evalúan por separado',()=>{
 const review=approval();review.grants.training=null;
 assert.equal(evaluate(doc,review,today).search.allowed,true);
 assert.equal(evaluate(doc,review,today).training.allowed,false);
 review.grants={search:null,training:grant('model_training')};
 assert.equal(evaluate(doc,review,today).search.allowed,false);
 assert.equal(evaluate(doc,review,today).training.allowed,true);
});
test('cada permiso necesita autorización, explotación comercial, obligaciones y evidencia',()=>{
 assert.deepEqual(evaluate(doc,approval(),today),{search:{allowed:true,reason:'purpose_cleared'},training:{allowed:true,reason:'purpose_cleared'}});
 for(const changes of [{commercialUse:false},{obligationsSatisfied:false},{evidenceLocator:''},{authorization:'unknown'},{purpose:'full_text_search'}]){
  const review=approval();Object.assign(review.grants.training,changes);
  assert.equal(evaluate(doc,review,today).training.allowed,false);
 }
});
test('constancias vencidas, futuras, inválidas o con funciones accesoras se rechazan',()=>{
 blocked(approval(),'review_outside_validity',doc,'2027-01-01');
 blocked(approval(),'review_outside_validity',doc,'2026-11-30');
 blocked(approval(),'invalid_evaluation_date',doc,'2026-11-31');
 const review=approval();Object.defineProperty(review,'status',{get(){throw Error('must not read');}});
 blocked(review,'review_required');
});
