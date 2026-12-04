import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const sha = /^[0-9a-f]{64}$/;
const maxBytes = 5 * 1024 * 1024;
const maxInventoryBytes = 128 * 1024;
const evidencePrefix = Buffer.from('777-LEGALTECH-ENSAYO\n');
const hasKeys = (obj, keys) => obj !== null && typeof obj === 'object' &&
  !Array.isArray(obj) && Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));

async function checkedRead(path, maxSize) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxSize) throw new Error('Archivo de ensayo no válido');
    const bytes = Buffer.alloc(stat.size + 1);
    let total = 0;
    while (total < bytes.length) {
      const { bytesRead } = await handle.read(bytes, total, bytes.length - total, total);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total !== stat.size) throw new Error('El archivo cambió durante la verificación');
    return bytes.subarray(0, total);
  } finally {
    await handle.close();
  }
}

function readShape(m, expectedFirmId) {
  if (!hasKeys(m, ['schema', 'synthetic', 'firmId', 'cases']) || m.schema !== 1 ||
      m.synthetic !== true || m.firmId !== expectedFirmId || !Array.isArray(m.cases) ||
      m.cases.length === 0 || m.cases.length > 50)
    throw new Error('Manifiesto no corresponde al ensayo o a la firma ficticia esperada');

  const cases = new Set();
  const files = new Map();
  for (const c of m.cases) {
    if (!hasKeys(c, ['id', 'firmId', 'documents']) || typeof c.id !== 'string' || !uuid.test(c.id) ||
        c.firmId !== expectedFirmId || cases.has(c.id) || !Array.isArray(c.documents))
      throw new Error('Expediente ficticio duplicado o fuera de alcance');
    cases.add(c.id);
    for (const d of c.documents) {
      if (!hasKeys(d, ['id', 'caseId', 'firmId', 'size', 'sha256']) || typeof d.id !== 'string' ||
          !uuid.test(d.id) || d.caseId !== c.id || d.firmId !== expectedFirmId ||
          !Number.isSafeInteger(d.size) || d.size < evidencePrefix.length || d.size > maxBytes ||
          typeof d.sha256 !== 'string' || !sha.test(d.sha256) || files.has(d.id + '.bin') || files.size >= 100)
        throw new Error('Documento ficticio duplicado, fuera de alcance o incorrecto');
      files.set(d.id + '.bin', d);
    }
  }
  if (!files.size) throw new Error('El ejercicio requiere al menos un documento ficticio');
  return { cases, files };
}

function inside(dir, target) {
  const rel = relative(dir, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel));
}

function reconcile(actual, inventory) {
  if (actual.cases.size !== inventory.cases.size ||
      [...actual.cases].some(id => !inventory.cases.has(id)) ||
      actual.files.size !== inventory.files.size ||
      [...actual.files].some(([name, doc]) => {
        const ref = inventory.files.get(name);
        return !ref || ref.caseId !== doc.caseId || ref.size !== doc.size || ref.sha256 !== doc.sha256;
      }))
    throw new Error('El paquete no coincide con el inventario independiente');
}

export async function verifyOffboardingFixture(root, expectedFirmId, independentInventoryPath) {
  if (typeof expectedFirmId !== 'string' || !uuid.test(expectedFirmId)) throw new Error('Indica la firma ficticia esperada');
  root = resolve(root);
  const attachments = join(root, 'documentos');
  if (!(await lstat(root)).isDirectory() || !(await lstat(attachments)).isDirectory())
    throw new Error('Se requieren carpetas de ensayo, no enlaces');
  const top = (await readdir(root)).sort();
  if (top.length !== 2 || top[0] !== 'documentos' || top[1] !== 'manifiesto.json') throw new Error('Contenido no previsto en el paquete');

  const parse = async path => JSON.parse((await checkedRead(path, maxInventoryBytes)).toString('utf8'));
  const manifest = readShape(await parse(join(root, 'manifiesto.json')), expectedFirmId);
  const { cases, files } = manifest;
  if (independentInventoryPath !== undefined) {
    let inventory;
    try {
      if (typeof independentInventoryPath !== 'string' || independentInventoryPath.trim() === '')
        throw new Error();
      const path = resolve(independentInventoryPath);
      if (inside(root, path) || inside(await realpath(root), await realpath(path)))
        throw new Error();
      inventory = readShape(await parse(path), expectedFirmId);
    } catch {
      throw new Error('Inventario independiente inválido; debe ser un archivo ficticio separado del paquete');
    }
    reconcile(manifest, inventory);
  }
  const names = await readdir(attachments);
  if (names.length !== files.size || names.some(name => !files.has(name)))
    throw new Error('Faltan documentos o hay archivos fuera del inventario');
  for (const name of names) {
    const d = files.get(name);
    const bytes = await checkedRead(join(attachments, name), maxBytes);
    if (bytes.length !== d.size || !bytes.subarray(0, evidencePrefix.length).equals(evidencePrefix) ||
        createHash('sha256').update(bytes).digest('hex') !== d.sha256)
      throw new Error('Contenido de ensayo no coincide con tamaño, marca o huella');
  }
  return { synthetic: true, cases: cases.size, documents: files.size,
    ...(independentInventoryPath !== undefined ? { reconciled: true } : {}) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (![4, 5].includes(process.argv.length)) {
    console.error('Uso: node tools/qa/verify-offboarding-fixture.mjs <directorio-del-ensayo> <id-firma-ficticia> [inventario-ficticio-independiente.json]');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await verifyOffboardingFixture(process.argv[2], process.argv[3], process.argv[4])));
    } catch {
      console.error('Paquete ficticio no verificado. No se autoriza entrega ni eliminación.');
      process.exitCode = 1;
    }
  }
}
