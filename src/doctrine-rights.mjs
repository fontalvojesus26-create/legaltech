const digest=/^[a-f0-9]{64}$/;
const ref=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const json=o=>o!==null&&typeof o==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
const fields=(o,keys)=>json(o)&&Object.keys(o).length===keys.length&&keys.every(k=>{
 const d=Object.getOwnPropertyDescriptor(o,k);
 return d?.enumerable&&Object.hasOwn(d,'value');
});
const valid=(s,pattern)=>typeof s==='string'&&pattern.test(s);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
 Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function https(s){
 if(typeof s!=='string'||s.length>2048||s!==s.trim())return false;
 try{const u=new URL(s);return u.href===s&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash;}
 catch{return false;}
}
const blocked=reason=>({allowed:false,reason});
const both=reason=>({search:blocked(reason),training:blocked(reason)});

// A trusted caller must supply independently authenticated human review.
// This helper does not authenticate reviewers, inspect a license, or hash the document.
export function evaluateDoctrineRights(document,review,asOf){
 if(!fields(document,['kind','editionId','sourceUrl','textSha256'])||document.kind!=='public_doctrine'||
    !valid(document.editionId,ref)||!https(document.sourceUrl)||!valid(document.textSha256,digest))
  return both('document_not_in_scope');
 if(!date(asOf))return both('invalid_evaluation_date');
 if(!fields(review,['status','reviewerRef','editionId','sourceUrl','textSha256','rightsHolderRef',
    'licenseRef','licenseEvidenceSha256','reviewedOn','validThrough','grants'])||
    review.status!=='approved'||![review.reviewerRef,review.rightsHolderRef,review.licenseRef].every(x=>valid(x,ref))||
    !valid(review.licenseEvidenceSha256,digest)||!date(review.reviewedOn)||!date(review.validThrough)||
    !fields(review.grants,['search','training']))return both('review_required');
 if(document.editionId!==review.editionId||document.sourceUrl!==review.sourceUrl||document.textSha256!==review.textSha256)
  return both('review_scope_mismatch');
 if(review.reviewedOn>asOf||asOf>review.validThrough)return both('review_outside_validity');
 function check(grant,purpose){
  if(!fields(grant,['purpose','authorization','commercialUse','obligationsSatisfied','evidenceLocator'])||
     grant.purpose!==purpose||grant.authorization!=='expressly_permitted'||grant.commercialUse!==true||
     grant.obligationsSatisfied!==true||typeof grant.evidenceLocator!=='string'||
     grant.evidenceLocator.trim().length<3||grant.evidenceLocator.length>300)return blocked('purpose_not_cleared');
  return {allowed:true,reason:'purpose_cleared'};
 }
 return {search:check(review.grants.search,'full_text_search'),training:check(review.grants.training,'model_training')};
}
