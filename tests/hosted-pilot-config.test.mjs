import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmPilotTarget} from '../tools/qa/hosted-pilot-config.mjs';
import {productionProjectRef} from '../src/portal-target.mjs';
const ref='abcdefghijklmnopqrst';
const config={projectRef:ref,url:'https://'+ref+'.supabase.co',publishableKey:'sb_publishable_test',
 productionReady:true,portalGateRequired:true};
test('preparación alojada: solo proyecto explícito distinto de producción, dos capas y sin portal externo',()=>{
 assert.deepEqual(confirmPilotTarget(ref,config),{...config,chatPortalEnabled:false});
 assert.throws(()=>confirmPilotTarget(productionProjectRef,{...config,projectRef:productionProjectRef,url:'https://'+productionProjectRef+'.supabase.co'}),/original/);
 assert.throws(()=>confirmPilotTarget(undefined,config),/Referencia/);
 assert.throws(()=>confirmPilotTarget(ref,{...config,url:'https://'+productionProjectRef+'.supabase.co'}),/no coincide/);
 assert.throws(()=>confirmPilotTarget(ref,{...config,projectRef:productionProjectRef}),/no coincide/);
 for(const bad of [{portalGateRequired:false},{productionReady:false},{chatPortalEnabled:true}])assert.throws(()=>confirmPilotTarget(ref,{...config,...bad}),/doble acceso/);
});
test('preparación alojada: no admite claves privadas ni campos inesperados',()=>{
 assert.throws(()=>confirmPilotTarget(ref,{...config,publishableKey:'sb_secret_test'}),/publicable/);
 assert.throws(()=>confirmPilotTarget(ref,{...config,service_role:'test'}),/campo no permitido/);
});
