import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const shell = readFileSync(new URL('../public/supabase.html', import.meta.url), 'utf8');

test('las ventanas de búsqueda, cancelación y acceso tienen nombre anunciado', () => {
  const dialogs = [...shell.matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/gi)];
  const names = new Map([
    ['shell-search-dialog', 'Buscar expediente'],
    ['lk-cancel-dialog', 'Cancelar enlace privado'],
    ['ac-edit-dialog', 'Gestionar acceso'],
  ]);
  for (const [, attributes, body] of dialogs) {
    const id = attributes.match(/\bid="([^"]+)"/)?.[1];
    if (!names.has(id)) continue;
    const label = attributes.match(/\baria-labelledby="([a-z0-9-]+)"/)?.[1];
    assert.ok(label, id);
    const heading = body.match(new RegExp(`<h[1-6]\\b[^>]*\\bid="${label}"[^>]*>([^<]+)<\\/h[1-6]>`, 'i'));
    assert.equal(heading?.[1].trim(), names.get(id), id);
    names.delete(id);
    assert.equal([...shell.matchAll(new RegExp(`\\bid="${label}"`, 'g'))].length, 1, id);
  }
  assert.deepEqual([...names.keys()], [], 'faltan diálogos del portal');
});
