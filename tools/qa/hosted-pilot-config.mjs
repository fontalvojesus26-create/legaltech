import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {productionProjectRef,projectOrigin} from '../../src/portal-target.mjs';

export function confirmPilotTarget(ref, config){
 if(ref===productionProjectRef)throw Error('El proyecto original no puede ser destino del piloto');
 const url=projectOrigin(ref);
 if(!config||typeof config!=='object'||Array.isArray(config))throw Error('Configuración de piloto inválida');
 const allowed=new Set(['projectRef','url','publishableKey','productionReady','portalGateRequired','chatPortalEnabled']);
 if(Object.keys(config).some(k=>!allowed.has(k)))throw Error('La configuración de piloto contiene un campo no permitido');
 if(config.projectRef!==ref||config.url!==url)throw Error('La configuración no coincide con el proyecto aislado');
 if(typeof config.publishableKey!=='string'||!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey))throw Error('Se necesita solo la clave publicable del entorno aislado');
 if(config.productionReady!==true||config.portalGateRequired!==true||config.chatPortalEnabled===true||
   (Object.hasOwn(config,'chatPortalEnabled')&&config.chatPortalEnabled!==false))throw Error('La ronda requiere doble acceso y portal externo deshabilitado');
 return {projectRef:ref,url,publishableKey:config.publishableKey,productionReady:true,portalGateRequired:true,chatPortalEnabled:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const [ref,file]=process.argv.slice(2);
  const config=confirmPilotTarget(ref,JSON.parse(await readFile(file,'utf8')));
  process.stdout.write(JSON.stringify(config)+'\n');
 }catch(error){
  // Parsing errors could contain input characters: never copy them to a build log.
  console.error(error instanceof SyntaxError?'Configuración JSON inválida':error.code?'No fue posible leer la configuración del piloto':error.message);
  process.exitCode=1;
 }
}
