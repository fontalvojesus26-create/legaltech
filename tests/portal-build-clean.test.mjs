import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run = promisify(execFile);
const source = new URL('../', import.meta.url);

test('compilación: descarta archivos obsoletos y mantiene el SQL de la portada fuera del sitio público', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lt-clean-build-'));
  try {
    for (const name of ['package.json', 'scripts', 'public', 'src']) {
      await cp(new URL(name, source), join(root, name), {
        recursive: true,
        filter: (path) => !path.endsWith('/public-config.json'),
      });
    }
    const dist = join(root, 'dist');
    await mkdir(dist);
    await writeFile(join(dist, 'archivo-obsoleto.txt'), 'marcador sintético');
    await run(process.execPath, [join(root, 'scripts/build-portal.mjs')]);
    const output = await readdir(dist);
    assert.ok(!output.includes('archivo-obsoleto.txt'));
    assert.ok(!output.some((name) => name.endsWith('.sql')));
    assert.match(await readFile(join(root, 'build', 'portal-release.sql'), 'utf8'), /lt21_portal_release/);
    const html = await readFile(join(dist, 'index.html'), 'utf8');
    assert.match(html, /id="gate-form"/);
    assert.doesNotMatch(html, /id="(?:login-form|workspace|mfa-form)"/);
    assert.equal(JSON.parse(await readFile(join(dist, 'public-config.json'), 'utf8')).productionReady, false);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('compilación de pruebas: fija otro proyecto, solo publica configuración permitida y rechaza referencias cruzadas', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lt-staging-build-'));
  try {
    for (const name of ['package.json', 'scripts', 'public', 'src']) {
      await cp(new URL(name, source), join(root, name), {
        recursive: true,
        filter: (path) => !path.endsWith('/public-config.json'),
      });
    }
    const ref = 'abcdefghijklmnopqrst';
    const production = 'wwiyzwsgtwctuyxgjyjj';
    const url = `https://${ref}.supabase.co`;
    const publicFile = join(root, 'test-config.json');
    const config = {
      url, projectRef: ref, publishableKey: 'sb_publishable_synthetic',
      productionReady: true, portalGateRequired: true,
      internalNote: 'do not copy',
    };
    const env = {...process.env, LEGALTECH_PUBLIC_CONFIG_FILE: publicFile};
    const build = (target) => run(process.execPath, [join(root, 'scripts/build-portal.mjs')], {
      env: {...env, LEGALTECH_STAGING_PROJECT_REF: target},
    });
    await writeFile(publicFile, JSON.stringify(config));
    await assert.rejects(build(production), /requieren proyectos Supabase distintos/);
    await assert.rejects(build('zzz'), /Referencia Supabase inválida/);
    await build(ref);
    const dist = join(root, 'dist');
    const text = await readFile(join(dist, '_headers'), 'utf8');
    assert.ok(text.includes(url));
    assert.ok(!text.includes(production));
    const settings = JSON.parse(await readFile(join(dist, 'public-config.json'), 'utf8'));
    assert.equal(settings.projectRef, ref);
    assert.ok(!Object.hasOwn(settings, 'internalNote'));
    const {createPortalGate} = await import(join(dist, 'portal-access.mjs'));
    const {verifyRemoteConfig} = await import(join(dist, 'remote-client.mjs'));
    assert.equal(typeof createPortalGate(settings).open, 'function');
    assert.equal(verifyRemoteConfig(settings).ref, ref);
    const wrong = {...settings, url: `https://${production}.supabase.co`, projectRef: production};
    assert.throws(() => createPortalGate(wrong), /Configuración/);
    assert.throws(() => verifyRemoteConfig(wrong), /proyecto autorizado/);
    await writeFile(publicFile, JSON.stringify(wrong));
    await assert.rejects(build(ref), /entorno seleccionado/);
    assert.deepEqual(JSON.parse(await readFile(join(dist, 'public-config.json'), 'utf8')), settings);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
