import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyOffboardingFixture } from '../tools/qa/verify-offboarding-fixture.mjs';

const firm = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const c = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const d = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'legaltech-offboarding-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const docs = join(dir, 'documentos');
  await mkdir(docs);
  const body = Buffer.from('777-LEGALTECH-ENSAYO\nContenido ficticio');
  const file = join(docs, d + '.bin');
  await writeFile(file, body);
  const doc = { id: d, caseId: c, firmId: firm, size: body.length, sha256: digest(body) };
  const m = { schema: 1, synthetic: true, firmId: firm, cases: [{ id: c, firmId: firm, documents: [doc] }] };
  const save = () => writeFile(join(dir, 'manifiesto.json'), JSON.stringify(m));
  await save();
  return { dir, docs, body, file, doc, m, save };
}
test('verifies the scoped synthetic package offline', async t => {
  const { dir } = await setup(t);
  assert.deepEqual(await verifyOffboardingFixture(dir, firm), { synthetic: true, cases: 1, documents: 1 });
  await assert.rejects(verifyOffboardingFixture(dir, other), /firma ficticia esperada/);
});
test('refuses mixed firms, wrong case membership, duplicates and paths', async t => {
  const { dir, doc, m, save } = await setup(t);
  for (const change of [{ firmId: other }, { caseId: other }, { id: '../otra-firma' }]) {
    m.cases[0].documents = [{ ...doc, ...change }];
    await save();
    await assert.rejects(verifyOffboardingFixture(dir, firm), /fuera de alcance/);
  }
  m.cases[0].documents = [doc, doc];
  await save();
  await assert.rejects(verifyOffboardingFixture(dir, firm), /duplicado/);
});
test('refuses loss, extras, symlinks and same-size byte changes', async t => {
  const { dir, docs, body, file } = await setup(t);
  await writeFile(file, Uint8Array.from(body, (byte, i) => i === body.length - 1 ? byte ^ 1 : byte));
  await assert.rejects(verifyOffboardingFixture(dir, firm), /huella/);
  await rm(file);
  await assert.rejects(verifyOffboardingFixture(dir, firm), /Faltan/);
  await symlink(join(dir, 'manifiesto.json'), file);
  await assert.rejects(verifyOffboardingFixture(dir, firm), { code: 'ELOOP' });
  await rm(file);
  await writeFile(file, body);
  await writeFile(join(docs, 'archivo-ajeno.bin'), 'Ensayo');
  await assert.rejects(verifyOffboardingFixture(dir, firm), /fuera del inventario/);
});
test('requires both synthetic declarations and no arbitrary manifest fields', async t => {
  const { dir, file, doc, m, save } = await setup(t);
  m.synthetic = false;
  await save();
  await assert.rejects(verifyOffboardingFixture(dir, firm), /Manifiesto/);
  m.synthetic = true;
  doc.storageURL = 'https://example.invalid';
  await save();
  await assert.rejects(verifyOffboardingFixture(dir, firm), /fuera de alcance/);
  delete doc.storageURL;
  const nonFixture = Buffer.from('contenido sin la marca de ensayo');
  await writeFile(file, nonFixture);
  doc.sha256 = digest(nonFixture);
  doc.size = nonFixture.length;
  await save();
  await assert.rejects(verifyOffboardingFixture(dir, firm), /coincide/);
});
