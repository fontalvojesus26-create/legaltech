import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const secondCase = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const secondDoc = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const thirdCase = '33333333-3333-3333-3333-333333333333';
const extraDoc = '44444444-4444-4444-4444-444444444444';

async function setupReconciliation(t) {
  const fixture = await setup(t);
  const inventoryDir = await mkdtemp(join(tmpdir(), 'legaltech-offboarding-inventory-'));
  t.after(() => rm(inventoryDir, { recursive: true, force: true }));
  const inventory = join(inventoryDir, 'inventario.json');
  const { docs, body, doc, m, save } = fixture;
  const newBody = Buffer.concat([body, Buffer.from(' adicional')]);
  await writeFile(join(docs, secondDoc + '.bin'), newBody);
  m.cases[0].documents.push({ ...doc, id: secondDoc, size: newBody.length, sha256: digest(newBody) });
  m.cases.push({ id: secondCase, firmId: firm, documents: [] });
  await save();
  const approved = structuredClone(m);
  approved.cases.reverse();
  approved.cases[1].documents.reverse();
  const writeInventory = value => writeFile(inventory, JSON.stringify(value));
  await writeInventory(approved);
  return { ...fixture, inventory, approved, writeInventory };
}

test('reconciles independent case and attachment sets in any order, including empty cases', async t => {
  const { dir, inventory } = await setupReconciliation(t);
  assert.deepEqual(await verifyOffboardingFixture(dir, firm), { synthetic: true, cases: 2, documents: 2 });
  assert.deepEqual(await verifyOffboardingFixture(dir, firm, inventory),
    { synthetic: true, cases: 2, documents: 2, reconciled: true });
});

test('does not reconcile omitted or extra cases and attachments, or mismatched document metadata', async t => {
  const { dir, inventory, approved, writeInventory } = await setupReconciliation(t);
  const mutations = [
    m => m.cases.shift(),
    m => m.cases.push({ id: thirdCase, firmId: firm, documents: [] }),
    m => m.cases[1].documents.pop(),
    m => m.cases[1].documents.push({ ...m.cases[1].documents[0], id: extraDoc }),
    m => { m.cases[1].documents[0].size++; },
    m => { m.cases[1].documents[0].sha256 = '0'.repeat(64); },
    m => { m.cases[0].documents.push({ ...m.cases[1].documents.pop(), caseId: secondCase }); },
  ];
  for (const mutate of mutations) {
    const inventoryWithMismatch = structuredClone(approved);
    mutate(inventoryWithMismatch);
    await writeInventory(inventoryWithMismatch);
    await assert.rejects(verifyOffboardingFixture(dir, firm, inventory));
  }
});

test('requires an independently located and strictly scoped synthetic inventory', async t => {
  const { dir, inventory, approved, writeInventory } = await setupReconciliation(t);
  await assert.rejects(verifyOffboardingFixture(dir, firm, join(dir, 'manifiesto.json')));
  const distinctButInternal = join(dir, 'documentos', 'inventario.json');
  await writeFile(distinctButInternal, JSON.stringify(approved));
  await assert.rejects(verifyOffboardingFixture(dir, firm, distinctButInternal));
  await rm(distinctButInternal);
  for (const change of [{ synthetic: false }, { firmId: other }, { extra: true }, { schema: 2 }]) {
    await writeInventory({ ...approved, ...change });
    await assert.rejects(verifyOffboardingFixture(dir, firm, inventory));
  }
});

test('CLI reports reconciliation only with a matching inventory and rejects discrepancies', async t => {
  const { dir, inventory, approved, writeInventory } = await setupReconciliation(t);
  const script = fileURLToPath(new URL('../tools/qa/verify-offboarding-fixture.mjs', import.meta.url));
  const cli = (...args) => spawnSync(process.execPath, [script, dir, firm, ...args], { encoding: 'utf8' });
  const integrityOnly = cli();
  assert.equal(integrityOnly.status, 0, integrityOnly.stderr);
  assert.deepEqual(JSON.parse(integrityOnly.stdout), { synthetic: true, cases: 2, documents: 2 });
  const match = cli(inventory);
  assert.equal(match.status, 0, match.stderr);
  assert.deepEqual(JSON.parse(match.stdout), { synthetic: true, cases: 2, documents: 2, reconciled: true });
  approved.cases.shift();
  await writeInventory(approved);
  const mismatch = cli(inventory);
  assert.equal(mismatch.status, 1);
  assert.equal(mismatch.stdout, '');
  assert.doesNotMatch(mismatch.stderr, new RegExp(firm));
});
