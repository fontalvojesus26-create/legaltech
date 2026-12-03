import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hash = (text) => createHash('sha256').update(text).digest('hex');
const normalize = (text) => text.replaceAll('\r\n', '\n');
const reviewed = new URL('./staging-schema.lock.json', import.meta.url);
const branch = {
  firm: '20261030011202',
  sync: '20261102152113',
  transportRepair: '20261102152519',
  caseRepair: '20261105141756',
};

function replaceOne(text, pattern, replacement) {
  const matches = text.match(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')) || [];
  if (matches.length !== 1) throw Error(`Se esperaba exactamente un bloque revisado; encontrados: ${matches.length}`);
  return text.replace(pattern, replacement);
}

export function adaptMigration(name, sql) {
  const version = name.slice(0,14);
  if (version === branch.transportRepair) {
    return '-- No se mueve ni recrea la extensión del transporte histórico en pruebas.\n';
  }
  if (version === branch.firm) {
    sql = replaceOne(sql, /^INSERT INTO public\.lt6_firms\(id,name\) VALUES\n[^;]+;\n/m,
      '-- Las firmas ficticias se crean después del esquema en las pruebas.\n');
  }
  if (version === branch.sync) {
    sql = replaceOne(sql, /^CREATE EXTENSION IF NOT EXISTS pg_cron;\nCREATE EXTENSION IF NOT EXISTS pg_net;\n/m,
      '-- El ensayo no instala extensiones para tareas ni para red.\n');
    sql = replaceOne(sql, /^INSERT INTO lt_private\.lt25_transport[^\n]+\n/m,
      '-- No se crea una clave de transporte en el ensayo.\n');
    sql = replaceOne(sql, /(^CREATE FUNCTION lt_private\.lt25_queue\([^\n]+AS \$\$\n)[\s\S]+?^END \$\$;/m,
      (_match, declaration) => declaration + "BEGIN\n RAISE EXCEPTION 'Sincronización deshabilitada en el entorno de pruebas' USING ERRCODE='0A000';\nEND $$;");
    sql = replaceOne(sql, /^SELECT cron\.schedule\([^\n]+\n/m,
      '-- No se programan tareas judiciales en el ensayo.\n');
  }
  if (version === branch.caseRepair) {
    sql = replaceOne(sql, /^DO \$\$DECLARE fixture record;BEGIN\n[\s\S]+?^END \$\$;\n/m,
      '-- No se consulta ni actualiza el registro histórico del piloto.\n');
  }
  if (/\b(?:cron\.(?:schedule|unschedule)|net\.(?:http_get|http_post|http_request_queue)|vault\.create_secret)\b/i.test(sql)
      || /wwiyzwsgtwctuyxgjyjj\.supabase\.co/i.test(sql)) {
    throw Error(`Dependencia de red, programación o destino activo en ${name}`);
  }
  return sql;
}

export async function prepareStagingSchema({migrationDir=join(root,'supabase','migrations')}={}) {
  const expected = JSON.parse(await readFile(reviewed,'utf8'));
  const files = (await readdir(migrationDir)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
  if (JSON.stringify(files) !== JSON.stringify(Object.keys(expected))) throw Error('Cambió el inventario SQL; revise el historial de nuevo');
  const result = [];
  for (const name of files) {
    const sql = normalize(await readFile(join(migrationDir,name),'utf8'));
    if (hash(sql) !== expected[name]) throw Error(`Pendiente de revisión: ${name}`);
    const adapted = adaptMigration(name,sql);
    result.push({name,sql:adapted,adapted:sql!==adapted});
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const steps = await prepareStagingSchema();
    const target = join(root,'build','staging-schema');
    await mkdir(target,{recursive:true});
    const header = '-- Borrador de ensayo. No aplicar a producción.\n';
    await writeFile(join(target,'schema.sql'),header+steps.map(s=>`\n-- ${s.name}\n${s.sql}`).join(''));
    await writeFile(join(target,'manifest.json'),JSON.stringify(steps.map(({name,adapted})=>({name,adapted})),null,2)+'\n');
    console.log(`${steps.length} archivos registrados; ${steps.filter(s=>s.adapted).length} adaptados para el ensayo local. Nada fue aplicado.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
