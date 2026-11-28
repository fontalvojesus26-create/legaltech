export const ALERT_KINDS=['termino','tarea','judicial_cotejo','judicial_estado','calculo'];
export const ALERT_VIEWS=['active','unread','critical','snoozed','all'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function alertReference(item){
 if(!item||!ALERT_KINDS.includes(item.kind)||!uuid.test(item.source_id)||!/^[a-f0-9]{64}$/.test(item.fingerprint)||!Number.isInteger(item.state_revision)||item.state_revision<0)throw Error('Actualiza el aviso antes de continuar');
 return{kind:item.kind,source_id:item.source_id,fingerprint:item.fingerprint,state_revision:item.state_revision};
}
export function alertDestination(item){
 alertReference(item);if(!uuid.test(item.case_id))throw Error('Expediente del aviso no disponible');
 if(['judicial_cotejo','judicial_estado'].includes(item.kind)){if(item.target!=='sync'||!uuid.test(item.watch_id))throw Error('Seguimiento no disponible');return{view:'sync',caseId:item.case_id,watchId:item.watch_id};}
 if(item.kind==='calculo'){if(item.target!=='terms'||!uuid.test(item.proposal_id))throw Error('Propuesta no disponible');return{view:'terms',caseId:item.case_id,proposalId:item.proposal_id};}
 if(item.kind==='tarea'){if(item.target!=='tasks')throw Error('Tarea no disponible');return{view:'tasks',caseId:item.case_id,taskId:item.source_id};}
 if(item.target!=='terms')throw Error('Término no disponible');return{view:'terms',caseId:item.case_id,deadlineId:item.source_id};
}
