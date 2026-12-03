import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { prepareStagingSchema } from './staging-schema.mjs';
import { productionProjectRef, projectOrigin } from '../../src/portal-target.mjs';

const plan = [[1,2],[3,19],[20,21],[22,23],[24,25],[26,27],[28,29],[30,31],[32,33],
 [34,35],[36,37],[38,39],[40,41],[42,43],[44,45],[46,52]];
const name = (a,b) => 'legaltech_qa_baseline_' + String(a).padStart(2,'0') + '_' + String(b).padStart(2,'0');

export function migrationCheckpoint({ref, metadata, names, ledger}) {
  projectOrigin(ref);
  if (ref === productionProjectRef || metadata?.target !== ref || metadata?.purpose !== 'synthetic-only-hosted-pilot' ||
      typeof metadata?.commit !== 'string' || !/^[a-f0-9]{40}$/.test(metadata.commit))
    throw Error('La preparación no corresponde al proyecto aislado');
  if (!Array.isArray(names) || names.length !== 52 ||
      !names.every((n,i) => /^\d{14}_[\w]+\.sql$/.test(n) && (!i || names[i-1] < n)))
    throw Error('Inventario de migraciones incompleto o fuera de orden');
  if (!Array.isArray(ledger?.migrations)) throw Error('Historial alojado inválido');
  const applied = ledger.migrations;
  if (applied.length > plan.length || applied.some((row,i) => {
    if (!row || typeof row.version !== 'string' || !/^\d{14}$/.test(row.version) ||
        row.name !== name(...plan[i])) return true;
    return i > 0 && applied[i-1].version >= row.version;
  })) throw Error('El historial no coincide con un prefijo del plan; no reaplicar');
  const pending = plan[applied.length];
  return {
    target: ref,
    commit: metadata.commit,
    appliedBlocks: applied.length,
    appliedChanges: applied.length ? plan[applied.length-1][1] : 0,
    totalChanges: names.length,
    next: pending ? { name: name(...pending), files: names.slice(pending[0]-1,pending[1]) } : null,
    executed: false,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [ref,bundle,ledgerFile] = process.argv.slice(2);
    if (process.argv.length !== 5) throw Error('Uso: node tools/qa/hosted-migration-checkpoint.mjs <ref-qa> <carpeta-paquete> <historial.json>');
    const metadata = JSON.parse(await readFile(join(bundle,'entrega.json'),'utf8'));
    const manifest = JSON.parse(await readFile(join(bundle,'privado','manifest.json'),'utf8'));
    const expected = await prepareStagingSchema();
    const schemaText = '-- Borrador de ensayo. No aplicar a producción.\n' +
      expected.map(s=>'\n-- '+s.name+'\n'+s.sql).join('');
    if (schemaText !== await readFile(join(bundle,'privado','schema.sql'),'utf8') ||
        JSON.stringify(manifest) !== JSON.stringify(expected.map(({name,adapted})=>({name,adapted}))))
      throw Error('El SQL o su inventario no coincide con el historial revisado de este checkout');
    const ledger = JSON.parse(await readFile(ledgerFile,'utf8'));
    console.log(JSON.stringify(migrationCheckpoint({ref, metadata, names: manifest.map(x=>x.name), ledger}),null,2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'No se pudo leer el historial o los metadatos JSON' : error.message);
    process.exitCode = 1;
  }
}
