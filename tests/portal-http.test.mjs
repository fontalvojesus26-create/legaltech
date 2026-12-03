import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);

test('portal HTTP: la entrada local entrega la puerta y sus recursos con las cabeceras previstas', {timeout: 10_000}, async () => {
  const child = spawn(process.execPath, ['src/portal-server.mjs'], {
    cwd: fileURLToPath(root), env: {...process.env, PORT: '0'},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  try {
    const [chunk] = await Promise.race([
      once(child.stdout, 'data'),
      closed.then(([code]) => { throw Error(`El servidor cerró antes de iniciar (${code})`); }),
    ]);
    const {version} = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
    const match = /v(\S+) en (http:\/\/127\.0\.0\.1:\d+)/.exec(String(chunk));
    assert.equal(match?.[1], version);
    assert.ok(match?.[2]);
    const origin = match[2];
    for (const route of ['/', '/supabase.html']) {
      const response = await fetch(origin + route);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const html = await response.text();
      assert.match(html, /id="gate-form"/);
      assert.doesNotMatch(html, /id="(?:login-form|workspace|mfa-form)"/);
    }
    const gate = await fetch(origin + '/portal-gate.js');
    assert.equal(gate.status, 200);
    assert.match(gate.headers.get('content-type'), /javascript/);
    await gate.text();
  } finally {
    child.kill();
    await closed;
  }
});
