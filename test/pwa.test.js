/**
 * Testes do app instalável: o /sw.js lista a interface e muda de versão
 * quando um arquivo muda (é assim que o celular percebe uma publicação nova).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { buildServiceWorker } from '../server/pwa.js';

/** Lê o objeto BUILD da primeira linha do service worker montado. */
const buildOf = (script) => JSON.parse(script.split('\n')[0].replace(/^const BUILD = /, '').replace(/;$/, ''));

describe('service worker', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'argos-pwa-'));
  const publicDir = path.join(dir, 'public');
  mkdirSync(path.join(publicDir, 'js'), { recursive: true });
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html>');
  writeFileSync(path.join(publicDir, 'js', 'main.js'), 'console.log(1)');
  writeFileSync(path.join(publicDir, '.escondido'), 'não entra');
  const vendor = path.join(dir, 'marked.js');
  writeFileSync(vendor, 'export {}');
  const options = { publicDir, extraFiles: { '/vendor/marked.js': vendor } };
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('lista a interface: "/" no lugar de index.html, bibliotecas incluídas, ocultos fora', () => {
    const { files, version } = buildOf(buildServiceWorker(options));
    assert.deepEqual(files, ['/', '/js/main.js', '/vendor/marked.js']);
    assert.match(version, /^[0-9a-f]{16}$/);
  });

  test('a versão só muda quando algum arquivo muda', () => {
    const first = buildOf(buildServiceWorker(options)).version;
    assert.equal(buildOf(buildServiceWorker(options)).version, first);
    writeFileSync(path.join(publicDir, 'js', 'main.js'), 'console.log(2)');
    assert.notEqual(buildOf(buildServiceWorker(options)).version, first);
  });

  test('o código do service worker vem logo depois da lista', () => {
    const script = buildServiceWorker(options);
    assert.match(script, /self\.addEventListener\('fetch'/);
    assert.match(script, /startsWith\('\/api\/'\)/, 'nunca guarda respostas da API');
  });
});
