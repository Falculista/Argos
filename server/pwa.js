/**
 * App instalável (PWA): monta o /sw.js com a lista de arquivos da interface.
 *
 * A versão é um resumo (hash) do conteúdo de todos os arquivos. Mudou um
 * arquivo, muda a versão, e o celular baixa a interface nova na próxima vez
 * que abrir o Argos com internet.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('./pwa/service-worker.js', import.meta.url));

/**
 * @param {object} options
 * @param {string} options.publicDir                 pasta da interface
 * @param {Record<string, string>} options.extraFiles endereço → arquivo no disco (ex.: /vendor/marked.js)
 */
export function buildServiceWorker({ publicDir, extraFiles }) {
  const files = new Map(); // endereço → caminho no disco
  for (const file of listFiles(publicDir)) {
    const url = `/${path.relative(publicDir, file).split(path.sep).join('/')}`;
    files.set(url === '/index.html' ? '/' : url, file);
  }
  for (const [url, file] of Object.entries(extraFiles)) files.set(url, file);

  const urls = [...files.keys()].sort();
  const hash = createHash('sha256');
  for (const url of urls) hash.update(url).update('\0').update(readFileSync(files.get(url))).update('\0');
  const template = readFileSync(TEMPLATE);
  hash.update(template);

  const build = { version: hash.digest('hex').slice(0, 16), files: urls };
  return `const BUILD = ${JSON.stringify(build)};\n${template}`;
}

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('.')) return [];
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/**
 * Rota GET /sw.js. Em produção monta uma vez (os arquivos não mudam);
 * em desenvolvimento monta a cada pedido, para refletir as edições.
 */
export function serviceWorkerRoute({ publicDir, extraFiles, cache }) {
  let built = null;
  return (_req, res) => {
    const body = cache ? (built ??= buildServiceWorker({ publicDir, extraFiles })) : buildServiceWorker({ publicDir, extraFiles });
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(body);
  };
}
